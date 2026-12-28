import { ChannelsClient } from '@openzeppelin/relayer-plugin-channels';
import { Address, Operation, xdr } from '@stellar/stellar-sdk';
import type { Money } from '../config.ts';
import { settings } from '../config.ts';

/** Code of the wallet contract players may create at our expense. */
export const WALLET_CODE = 'c514d35ea67eaea9bfc1fb3327854c0c06111bc1ddebd4fe217c504c1004b9e1';

export interface RelayRequest {
  func: string;
  auth: string[];
}

/** Only what the game needs is paid for: creating a wallet, and calls of the escrow contract. */
export function allowed(func: xdr.HostFunction, contractId: string): boolean {
  if (func.type === 'hostFunctionTypeInvokeContract') {
    const call = func.invokeContract;
    return Address.fromScAddress(call.contractAddress).toString() === contractId && ['stake', 'reclaim'].includes(String(call.functionName));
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

  async send({ func, auth }: RelayRequest): Promise<{ hash: string }> {
    const call = xdr.HostFunction.fromXdr(func, 'base64');
    if (!allowed(call, this.money.chain.contractId)) throw new Error('This server only pays for playing the game.');
    if (this.channels) {
      try {
        const { hash } = await this.channels.submitSorobanTransaction({ func, auth });
        if (hash) return { hash };
      } catch (error) {
        console.warn('Stellar Channels did not take the call, paying for it ourselves:', String(error).slice(0, 200));
      }
    }
    const entries = auth.map((entry) => xdr.SorobanAuthorizationEntry.fromXdr(entry, 'base64'));
    return this.money.sponsor.submit(Operation.invokeHostFunction({ func: call, auth: entries }));
  }
}
