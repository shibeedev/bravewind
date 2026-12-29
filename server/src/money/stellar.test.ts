import { Contract, Keypair, Networks, SorobanDataBuilder, StrKey, rpc, xdr, type Transaction } from '@stellar/stellar-sdk';
import { describe, expect, it } from 'vitest';
import { Rejected, Unreachable } from './chain.ts';
import { Account } from './stellar.ts';

const key = Keypair.random();
const call = new Contract(StrKey.encodeContract(key.rawPublicKey())).call('settle');
const account = (id: string) => xdr.LedgerKey.account(new xdr.LedgerKeyAccount({ accountId: Keypair.fromPublicKey(id).xdrAccountId() }));

/** A node that answers every trial run the same way and confirms whatever is sent. */
function node(trial: object) {
  const sent: Transaction[] = [];
  const answers = {
    trial,
    getAccount: async () => ({ accountId: () => key.publicKey(), sequenceNumber: () => '1', incrementSequenceNumber() {} }),
    simulateTransaction: async () => answers.trial,
    sendTransaction: async (tx: Transaction) => (sent.push(tx), { status: 'PENDING' }),
    getTransaction: async () => ({ status: 'SUCCESS', ledger: 100 }),
  };
  return { sent, answers, account: new Account(answers as unknown as rpc.Server, Networks.TESTNET, key) };
}
const fine = (data = new SorobanDataBuilder(), fee = '1000') => ({
  _parsed: true, id: '1', latestLedger: 99, events: [], minResourceFee: fee, transactionData: data, result: { auth: [], retval: xdr.ScVal.scvVoid() },
});

describe('sending to Stellar', () => {
  it('does not believe a refusal of a node that is behind our own last transaction', async () => {
    const { account: ours, answers } = node(fine());
    await ours.submit(call);
    answers.trial = { _parsed: true, id: '2', latestLedger: 99, events: [], error: 'nobody by that code' };
    await expect(ours.submit(call)).rejects.toThrow(Unreachable);
    answers.trial = { ...answers.trial, latestLedger: 100 };
    await expect(ours.submit(call)).rejects.toThrow(Rejected);
  });

  it('asks again when a node does not know our account', async () => {
    const { account: ours, answers, sent } = node(fine());
    const { getAccount } = answers;
    let asked = 0;
    answers.getAccount = async () => {
      if (++asked < 3) throw new Error('Account not found');
      return getAccount();
    };
    await ours.submit(call);
    expect(sent).toHaveLength(1);
    answers.getAccount = async () => Promise.reject(new Error('Account not found'));
    await expect(ours.submit(call)).rejects.toThrow(Unreachable);
    expect(sent).toHaveLength(1);
  });

  it('pays for nothing dearer than allowed', async () => {
    const { account: ours, sent } = node(fine(undefined, '5001'));
    await expect(ours.submit(call, { maxFee: 5000n })).rejects.toThrow(/too much/);
    expect(sent).toEqual([]);
    await ours.submit(call, { maxFee: 5001n });
    expect(sent).toHaveLength(1);
  });

  it('expects that any account it pays may change after the trial run', async () => {
    const wallet = Keypair.random().publicKey();
    const { account: ours, sent } = node(fine(new SorobanDataBuilder().setReadOnly([account(wallet)]).setResources(10, 20, 30).setResourceFee('40')));
    await ours.submit(call, { pays: true });
    const { ext } = (sent[0].toEnvelope() as unknown as { value: { tx: { ext: { value: xdr.SorobanTransactionData } } } }).value.tx;
    const { footprint, writeBytes } = ext.value.resources;
    expect([footprint.readOnly.length, footprint.readWrite.length]).toEqual([0, 1]);
    expect(writeBytes).toBeGreaterThan(3000);
  });
});
