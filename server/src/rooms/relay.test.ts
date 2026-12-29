import { Address, Contract, Keypair, StrKey, nativeToScVal, xdr } from '@stellar/stellar-sdk';
import { describe, expect, it } from 'vitest';
import { allowed } from './relay.ts';

const newContract = () => StrKey.encodeContract(Keypair.random().rawPublicKey());
const [escrow, player] = [newContract(), newContract()];
const u64 = (v: string) => nativeToScVal(BigInt(v), { type: 'u64' });

function call(contract: string, name: string, ...args: xdr.ScVal[]) {
  const { body } = new Contract(contract).call(name, ...args);
  if (body.type !== 'invokeHostFunction') throw new Error('not a call');
  return body.invokeHostFunctionOp.hostFunction;
}
const placeOf = (who: string, room: string, character: string) => [new Address(who).toScVal(), u64(room), u64(character), u64('99'), xdr.ScVal.scvBytes(Buffer.alloc(64))];
const stake = (who: string, room = '7', character = '9') => call(escrow, 'stake', ...placeOf(who, room, character));

const invocation = new xdr.SorobanAuthorizedInvocation({
  function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
    new xdr.InvokeContractArgs({ contractAddress: new Address(escrow).toScAddress(), functionName: 'stake', args: [] }),
  ),
  subInvocations: [],
});
const signed = new xdr.SorobanAuthorizationEntry({
  credentials: xdr.SorobanCredentials.sorobanCredentialsAddress(
    new xdr.SorobanAddressCredentials({ address: new Address(player).toScAddress(), nonce: 1n, signatureExpirationLedger: 1, signature: xdr.ScVal.scvVoid() }),
  ),
  rootInvocation: invocation,
});
const borrowed = new xdr.SorobanAuthorizationEntry({ credentials: xdr.SorobanCredentials.sorobanCredentialsSourceAccount(), rootInvocation: invocation });

const seat = (wallet: string, room: string, character: string) => wallet === player && room === '7' && character === '9';

describe('what the server pays for', () => {
  it('is the stake of a promised seat, signed by the player', () => {
    expect(allowed(stake(player), [signed], escrow, seat)).toBe(true);
  });

  it('is never a call that borrows the consent of the paying account', () => {
    expect(allowed(stake(player), [], escrow, seat)).toBe(false);
    expect(allowed(stake(player), [borrowed], escrow, seat)).toBe(false);
    expect(allowed(stake(player), [signed, borrowed], escrow, seat)).toBe(false);
  });

  it('is no other seat, wallet, function or contract', () => {
    expect(allowed(stake(player, '8'), [signed], escrow, seat)).toBe(false);
    expect(allowed(stake(player, '7', '10'), [signed], escrow, seat)).toBe(false);
    expect(allowed(stake(Keypair.random().publicKey()), [signed], escrow, seat)).toBe(false);
    expect(allowed(call(escrow, 'settle'), [signed], escrow, seat)).toBe(false);
    expect(allowed(call(newContract(), 'stake', ...placeOf(player, '7', '9')), [signed], escrow, seat)).toBe(false);
  });
});
