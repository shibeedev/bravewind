import {
  Account as Source, Address, BASE_FEE, Contract, Keypair, Operation, TransactionBuilder, contract, hash, nativeToScVal, rpc, scValToNative, xdr,
  type Transaction,
} from '@stellar/stellar-sdk';
import type { Seat } from '@arena/shared';
import { Rejected, Unreachable, type Chain, type ChainCharacter, type ChainEvent, type ChainOp } from './chain.ts';

const TX_SECONDS = 40;
/** A node searches 10,000 ledgers from the start. A little less keeps the newest ones in: half a day. */
const SEARCH_BACK = 9_000;
const PAGE = 200;
const FEE = String(Number(BASE_FEE) * 100);
/** An account with every signer it can have stays below this many bytes. */
const ACCOUNT_BYTES = 4_000;
/** Pays for that many bytes more than twice. What is left over comes back. */
const ACCOUNT_FEE = 20_000n;
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));

/**
 * A wallet can go from refusing money to taking it, or back, between the trial run and the real one.
 * The trial lists only what it changed itself, and then the network throws the whole report out. So
 * every account that may be paid is listed as changing, with room to spare.
 */
function expectPayments({ transactionData: data }: rpc.Api.SimulateTransactionSuccessResponse) {
  const isAccount = (key: xdr.LedgerKey) => key.type === 'account' || key.type === 'trustline';
  const [reads, writes] = [data.getReadOnly(), data.getReadWrite()];
  const payees = [...reads, ...writes].filter(isAccount).length;
  if (payees === 0) return;
  const { resources, resourceFee } = data.build();
  data.setReadOnly(reads.filter((key) => !isAccount(key))).setReadWrite([...writes, ...reads.filter(isAccount)]);
  data.setResources(resources.instructions, resources.diskReadBytes + payees * ACCOUNT_BYTES, resources.writeBytes + payees * ACCOUNT_BYTES);
  data.setResourceFee(resourceFee + BigInt(payees) * ACCOUNT_FEE);
}

export interface SubmitOptions {
  /** It pays players, whose wallets may change meanwhile. */
  pays?: boolean;
  /** Refuse it when the network asks for more than this. */
  maxFee?: bigint;
}

export interface Submitted {
  hash: string;
  value: unknown;
}

/** Signs and sends transactions of one account, one after the other, and waits for the result of each. */
export class Account {
  private last: Promise<unknown> = Promise.resolve();
  /** The ledger of our latest confirmed transaction. */
  private seen = 0;
  readonly server: rpc.Server;
  readonly passphrase: string;
  readonly key: Keypair;

  constructor(server: rpc.Server, passphrase: string, key: Keypair) {
    this.server = server;
    this.passphrase = passphrase;
    this.key = key;
  }

  submit(operation: xdr.Operation, options: SubmitOptions = {}): Promise<Submitted> {
    const next = this.last.then(() => this.send(operation, options));
    this.last = next.catch(() => {});
    return next;
  }

  private async send(operation: xdr.Operation, options: SubmitOptions): Promise<Submitted> {
    const tx = await this.prepare(operation, options);
    let sent: rpc.Api.SendTransactionResponse;
    try {
      sent = await this.server.sendTransaction(tx);
    } catch {
      // The network may have taken it anyway: only the ledger can tell.
      return this.result(tx);
    }
    if (sent.status === 'ERROR' || sent.status === 'TRY_AGAIN_LATER') throw new Unreachable(`not accepted: ${sent.status}`);
    return this.result(tx);
  }

  /** Now and then a node of the test network does not know the account. The next one asked does. */
  private async ownAccount(tries = 3): Promise<Source> {
    try {
      return await this.server.getAccount(this.key.publicKey());
    } catch (error) {
      if (tries <= 1) throw error;
      await wait(500);
      return this.ownAccount(tries - 1);
    }
  }

  private async prepare(operation: xdr.Operation, { pays, maxFee }: SubmitOptions): Promise<Transaction> {
    let simulated: rpc.Api.SimulateTransactionResponse;
    let tx: Transaction;
    try {
      const source = await this.ownAccount();
      tx = new TransactionBuilder(source, { fee: FEE, networkPassphrase: this.passphrase })
        .addOperation(operation)
        .setTimeout(TX_SECONDS)
        .build();
      simulated = await this.server.simulateTransaction(tx);
    } catch (error) {
      throw new Unreachable(String(error));
    }
    if (rpc.Api.isSimulationError(simulated)) {
      if (simulated.latestLedger < this.seen) throw new Unreachable('this node has not seen our latest report yet');
      throw new Rejected(simulated.error);
    }
    if (maxFee !== undefined && BigInt(simulated.minResourceFee) > maxFee) throw new Rejected('this call costs too much');
    if (pays) expectPayments(simulated);
    const ready = rpc.assembleTransaction(tx, simulated).build();
    ready.sign(this.key);
    return ready;
  }

  /** Waits until the ledger has the transaction, or can no longer take it. Never guesses. */
  private async result(tx: Transaction): Promise<Submitted> {
    const id = Buffer.from(tx.hash()).toString('hex');
    const deadline = Number(tx.timeBounds!.maxTime);
    for (;;) {
      await wait(1000);
      let found: rpc.Api.GetTransactionResponse;
      try {
        found = await this.server.getTransaction(id);
      } catch {
        continue;
      }
      if (found.status === 'SUCCESS') {
        this.seen = found.ledger;
        return { hash: id, value: found.returnValue && scValToNative(found.returnValue) };
      }
      if (found.status === 'FAILED') throw new Rejected(`transaction ${id} failed`);
      if (found.latestLedgerCloseTime > deadline) throw new Unreachable(`transaction ${id} expired`);
    }
  }
}

export interface EscrowSetup {
  token: string;
  feeTo: string;
  stake: bigint;
  silence: bigint;
  longest: bigint;
}

/** Uploads the contract and creates an instance of it. Returns the contract id. */
export async function deploy(operator: Account, wasm: Buffer, setup: EscrowSetup): Promise<string> {
  await operator.submit(Operation.uploadContractWasm({ wasm }));
  const spec = contract.Spec.fromWasm(wasm);
  const config = {
    operator: operator.key.publicKey(), gate: operator.key.rawPublicKey(), token: setup.token, fee_to: setup.feeTo, stake: setup.stake, fee_bps: 500, silence: setup.silence, longest: setup.longest,
  };
  const made = await operator.submit(
    Operation.createCustomContract({
      address: new Address(operator.key.publicKey()),
      wasmHash: hash(wasm),
      constructorArgs: spec.funcArgsToScVals('__constructor', { config }),
    }),
  );
  return String(made.value);
}

const u64 = (code: string) => nativeToScVal(BigInt(code), { type: 'u64' });
const TAG = { start: 'Start', beat: 'Beat', kill: 'Kill', fall: 'Fall', pick: 'Pick', extract: 'Extract', refund: 'Refund', return: 'Return' } as const;

function argumentsOf(op: ChainOp): string[] {
  switch (op.op) {
    case 'start':
    case 'beat':
      return [op.room];
    case 'kill':
      return [op.killer, op.victim];
    case 'pick':
      return [op.from, op.to];
    default:
      return [op.character];
  }
}

/** The escrow contract on Stellar, driven by the operator's account. */
export class StellarChain implements Chain {
  private readonly escrow: Contract;
  readonly operator: Account;
  readonly contractId: string;

  constructor(operator: Account, contractId: string) {
    this.operator = operator;
    this.contractId = contractId;
    this.escrow = new Contract(contractId);
  }

  /** The operator's key also signs transactions, but only ever their 32 byte hashes, never a text like this. */
  permit(wallet: string, room: string, character: string, until: number) {
    const [contractId, player] = [this.contractId, wallet].map((id) => new Address(id).toScVal());
    const place = xdr.ScVal.scvVec([xdr.ScVal.scvSymbol('seat'), contractId, player, u64(room), u64(character), u64(String(until))]);
    return Buffer.from(this.operator.key.sign(Buffer.from(place.toXdr()))).toString('base64');
  }

  async settle(ops: ChainOp[]) {
    const report = xdr.ScVal.scvVec(ops.map((op) => xdr.ScVal.scvVec([xdr.ScVal.scvSymbol(TAG[op.op]), ...argumentsOf(op).map(u64)])));
    return (await this.operator.submit(this.escrow.call('settle', report), { pays: true })).hash;
  }

  /** The call a wallet signs to pay for a place. */
  stakeCall(wallet: string, { room, character, until, permit }: Seat) {
    const seat = nativeToScVal(Buffer.from(permit, 'base64'), { type: 'bytes' });
    return this.escrow.call('stake', new Address(wallet).toScVal(), u64(room), u64(character), u64(String(until)), seat);
  }

  /** Asks the contract something. Costs nothing and changes nothing. */
  private async read(name: string, code: string): Promise<any> {
    const { server, passphrase, key } = this.operator;
    // Nothing is sent, so the number of the next transaction does not matter.
    const tx = new TransactionBuilder(new Source(key.publicKey(), '0'), { fee: BASE_FEE, networkPassphrase: passphrase })
      .addOperation(this.escrow.call(name, u64(code)))
      .setTimeout(30)
      .build();
    const simulated = await server.simulateTransaction(tx);
    if (rpc.Api.isSimulationError(simulated)) throw new Error(simulated.error);
    return simulated.result && scValToNative(simulated.result.retval);
  }

  async character(code: string): Promise<ChainCharacter | null> {
    const value = await this.read('character', code);
    if (!value) return null;
    return { room: String(value.room), owner: value.owner, balance: value.balance, status: [value.status].flat()[0] };
  }

  async alive(room: string) {
    return Number((await this.read('room', room))?.alive ?? 0);
  }

  async events(room: string): Promise<ChainEvent[]> {
    const { server } = this.operator;
    const { sequence } = await server.getLatestLedger();
    const filters = [{ type: 'contract' as const, contractIds: [this.contractId], topics: [['*', u64(room).toXdr('base64')]] }];
    const all: ChainEvent[] = [];
    let page = await server.getEvents({ startLedger: Math.max(1, sequence - SEARCH_BACK), filters, limit: PAGE });
    for (;;) {
      for (const e of page.events) {
        const [kind, value] = [String(scValToNative(e.topic[0])), scValToNative(e.value)];
        const at = (field: string) => String(value[field]);
        if (kind === 'kill') all.push({ op: { op: kind, room, killer: at('killer'), victim: at('victim') }, tx: e.txHash });
        else if (kind === 'pick') all.push({ op: { op: kind, room, from: at('from'), to: at('to') }, tx: e.txHash });
        else if (kind === 'stake' || kind === 'fall' || kind === 'extract' || kind === 'refund' || kind === 'return') all.push({ op: { op: kind, room, character: at('character') }, tx: e.txHash });
      }
      if (page.events.length < PAGE) return all;
      page = await server.getEvents({ cursor: page.cursor, filters, limit: PAGE });
    }
  }
}
