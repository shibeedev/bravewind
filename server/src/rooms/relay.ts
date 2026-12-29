import { ChannelsClient } from '@openzeppelin/relayer-plugin-channels';
import { Address, Operation, scValToNative, xdr } from '@stellar/stellar-sdk';
import type { Money } from '../config.ts';
import { settings } from '../config.ts';

/** Code of the wallet contract players may create at our expense. */
export const WALLET_CODE = 'c514d35ea67eaea9bfc1fb3327854c0c06111bc1ddebd4fe217c504c1004b9e1';

/** Ten times what a wallet or a stake costs, in stroops. Nobody shall empty the account with dearer calls. */
const MAX_FEE = 5_000_000n;

export interface RelayRequest {
  func: string;
  auth: string[];
}

/** Whether a wallet was promised this very seat and has not paid for it yet. */
export type SeatCheck = (wallet: string, room: string, character: string) => boolean;

/**
 * Only what the game needs is paid for: creating a wallet, and the stake of a promised seat. The call
 * must carry the player's own consent. A call without it would borrow the consent of the account that
 * pays, which is ours.
 */
export function allowed(func: xdr.HostFunction, auth: xdr.SorobanAuthorizationEntry[], contractId: string, seat: SeatCheck): boolean {
  if (auth.length === 0 || auth.some((entry) => entry.credentials.type === 'sorobanCredentialsSourceAccount')) return false;
  if (func.type === 'hostFunctionTypeInvokeContract') {
    const { contractAddress, functionName, args } = func.invokeContract;
    if (Address.fromScAddress(contractAddress).toString() !== contractId || String(functionName) !== 'stake' || args.length !== 5) return false;
    const [player, room, character] = args.map((arg) => String(scValToNative(arg)));
    return seat(player, room, character);
  }
  if (func.type === 'hostFunctionTypeCreateContractV2') {
    const { executable } = func.createContractV2;
    return executable.type === 'contractExecutableWasm' && Buffer.from(executable.wasmHash.toXdr()).toString('hex') === WALLET_CODE;
  }
  return false;
}

/** Sends a player's signed call and pays its network fee, so players never need any for it. */
export class Relay {
  private readonly money: Money;
  private readonly channels: ChannelsClient | null;

  constructor(money: Money) {
    this.money = money;
    this.channels = money.channelsKey ? new ChannelsClient({ baseUrl: settings.channelsUrl, apiKey: money.channelsKey }) : null;
  }

  async send({ func, auth }: RelayRequest, seat: SeatCheck): Promise<{ hash: string }> {
    const call = xdr.HostFunction.fromXdr(func, 'base64');
    const entries = auth.map((entry) => xdr.SorobanAuthorizationEntry.fromXdr(entry, 'base64'));
    if (!allowed(call, entries, this.money.chain.contractId, seat)) throw new Error('This server only pays for playing the game.');
    if (this.channels) {
      try {
        const { hash } = await this.channels.submitSorobanTransaction({ func, auth });
        if (hash) return { hash };
      } catch (error) {
        console.warn('Stellar Channels did not take the call, paying for it ourselves:', String(error).slice(0, 200));
      }
    }
    return this.money.sponsor.submit(Operation.invokeHostFunction({ func: call, auth: entries }), { maxFee: MAX_FEE });
  }
}
