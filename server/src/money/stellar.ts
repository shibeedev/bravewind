import {
  Address, BASE_FEE, Contract, Keypair, Operation, TransactionBuilder, contract, hash, nativeToScVal, rpc, scValToNative, xdr,
  type Transaction,
} from '@stellar/stellar-sdk';
import { Rejected, Unreachable, type Chain, type ChainCharacter, type ChainOp } from './chain.ts';

const TX_SECONDS = 40;
/** A node searches 10,000 ledgers from the start. A little less keeps the newest ones in: half a day. */
const SEARCH_BACK = 9_000;
const FEE = String(Number(BASE_FEE) * 100);
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));

export interface Submitted {
  hash: string;
  value: unknown;
}

/** Signs and sends transactions of one account, one after the other, and waits for the result of each. */
export class Account {
  private last: Promise<unknown> = Promise.resolve();
  readonly server: rpc.Server;
  readonly passphrase: string;
  readonly key: Keypair;

  constructor(server: rpc.Server, passphrase: string, key: Keypair) {
    this.server = server;
    this.passphrase = passphrase;
    this.key = key;
  }

  submit(operation: xdr.Operation): Promise<Submitted> {
    const next = this.last.then(() => this.send(operation));
    this.last = next.catch(() => {});
    return next;
  }

  private async send(operation: xdr.Operation): Promise<Submitted> {
    const tx = await this.prepare(operation);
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

  private async prepare(operation: xdr.Operation): Promise<Transaction> {
    let simulated: rpc.Api.SimulateTransactionResponse;
    let tx: Transaction;
    try {
      const source = await this.server.getAccount(this.key.publicKey());
      tx = new TransactionBuilder(source, { fee: FEE, networkPassphrase: this.passphrase })
        .addOperation(operation)
        .setTimeout(TX_SECONDS)
        .build();
      simulated = await this.server.simulateTransaction(tx);
    } catch (error) {
      throw new Unreachable(String(error));
    }
    if (rpc.Api.isSimulationError(simulated)) throw new Rejected(simulated.error);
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
      if (found.status === 'SUCCESS') return { hash: id, value: found.returnValue && scValToNative(found.returnValue) };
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
}

/** Uploads the contract and creates an instance of it. Returns the contract id. */
export async function deploy(operator: Account, wasm: Buffer, setup: EscrowSetup): Promise<string> {
  await operator.submit(Operation.uploadContractWasm({ wasm }));
  const spec = contract.Spec.fromWasm(wasm);
  const config = {
    operator: operator.key.publicKey(), token: setup.token, fee_to: setup.feeTo, stake: setup.stake, fee_bps: 500, silence: setup.silence,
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
const TAG = { start: 'Start', beat: 'Beat', kill: 'Kill', fall: 'Fall', pick: 'Pick', extract: 'Extract', refund: 'Refund' } as const;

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

  async settle(ops: ChainOp[]) {
    const report = xdr.ScVal.scvVec(ops.map((op) => xdr.ScVal.scvVec([xdr.ScVal.scvSymbol(TAG[op.op]), ...argumentsOf(op).map(u64)])));
    return (await this.operator.submit(this.escrow.call('settle', report))).hash;
  }

  async character(code: string): Promise<ChainCharacter | null> {
    const { server, passphrase, key } = this.operator;
    const source = await server.getAccount(key.publicKey());
    const tx = new TransactionBuilder(source, { fee: BASE_FEE, networkPassphrase: passphrase })
      .addOperation(this.escrow.call('character', u64(code)))
      .setTimeout(30)
      .build();
    const simulated = await server.simulateTransaction(tx);
    if (rpc.Api.isSimulationError(simulated)) throw new Error(simulated.error);
    const value = simulated.result && scValToNative(simulated.result.retval);
    if (!value) return null;
    return { room: String(value.room), owner: value.owner, balance: value.balance, status: [value.status].flat()[0] };
  }

  async findTx(kind: 'stake' | 'refund', room: string, character: string) {
    const { server } = this.operator;
    const { sequence } = await server.getLatestLedger();
    const topics = [[xdr.ScVal.scvSymbol(kind).toXdr('base64'), u64(room).toXdr('base64')]];
    const found = await server.getEvents({
      startLedger: Math.max(1, sequence - SEARCH_BACK), filters: [{ type: 'contract', contractIds: [this.contractId], topics }], limit: 200,
    });
    const event = found.events.find((e) => String(scValToNative(e.value).character) === character);
    return event?.txHash ?? null;
  }
}
