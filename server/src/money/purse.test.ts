import { Keypair, Networks, SorobanDataBuilder, StrKey, rpc, scValToNative, xdr, type Transaction } from '@stellar/stellar-sdk';
import { describe, expect, it } from 'vitest';
import { StellarPurse } from './purse.ts';
import { Account, StellarChain } from './stellar.ts';

const STAKE = 100_000_000n;
const contractId = StrKey.encodeContract(Keypair.random().rawPublicKey());
const seat = { room: '7', character: '42', match: 'm', ticket: 't', until: 1_900_000_000, permit: Buffer.alloc(64, 5).toString('base64') };

/** A purse whose wallet holds this much, on a node that takes everything. Null: the account does not exist. */
function purseWith(balance: bigint | null) {
  const sent: Transaction[] = [];
  const [funded, kept]: [string[], string[]] = [[], []];
  const server = {
    getAccount: async (id: string) => ({ accountId: () => id, sequenceNumber: () => '1', incrementSequenceNumber() {} }),
    getAccountEntry: async (id: string) => {
      if (funded.includes(id)) return { balance: STAKE * 1000n };
      if (balance === null) throw new Error('Account not found');
      return { balance };
    },
    simulateTransaction: async () => ({
      _parsed: true, id: '1', latestLedger: 99, events: [], minResourceFee: '1000', transactionData: new SorobanDataBuilder(), result: { auth: [], retval: xdr.ScVal.scvVoid() },
    }),
    sendTransaction: async (tx: Transaction) => (sent.push(tx), { status: 'PENDING' }),
    getTransaction: async () => ({ status: 'SUCCESS', ledger: 100 }),
  } as unknown as rpc.Server;
  const account = new Account(server, Networks.TESTNET, Keypair.random());
  const purse = new StellarPurse({
    account, chain: new StellarChain(account, contractId), stake: STAKE, fund: async (key) => void funded.push(key.publicKey()), keep: (key) => kept.push(key.publicKey()),
  });
  return { purse, first: account.key.publicKey(), sent, funded, kept };
}

describe('the wallet of the bots', () => {
  it('pays for a place with the call every player signs', async () => {
    const { purse, first, sent } = purseWith(STAKE * 500n);
    await purse.stake(seat);
    expect(sent).toHaveLength(1);
    expect(sent[0].source).toBe(first);
    const [call] = sent[0].operations as unknown as { func: { invokeContract: { functionName: unknown; args: xdr.ScVal[] } } }[];
    const { functionName, args } = call.func.invokeContract;
    expect(String(functionName)).toBe('stake');
    expect(args.map((arg) => scValToNative(arg)).map((v) => (v instanceof Uint8Array ? Buffer.from(v).toString('base64') : String(v)))).toEqual([first, '7', '42', '1900000000', seat.permit]);
    expect(purse.wallet).toBe(first);
  });

  it('is replaced by a fresh one when it runs low, and that is remembered', async () => {
    const { purse, first, funded, kept } = purseWith(STAKE * 9n);
    await purse.refill();
    expect(purse.wallet).not.toBe(first);
    expect([funded, kept]).toEqual([[purse.wallet], [purse.wallet]]);
    await purse.refill();
    expect(funded).toHaveLength(1);
  });

  it('is filled, not replaced, when it does not exist yet', async () => {
    const { purse, first, funded, kept } = purseWith(null);
    await purse.refill();
    expect([purse.wallet, funded, kept]).toEqual([first, [first], []]);
  });
});
