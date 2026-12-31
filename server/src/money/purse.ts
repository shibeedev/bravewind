import { Keypair } from '@stellar/stellar-sdk';
import type { Seat } from '@arena/shared';
import { Account, type StellarChain } from './stellar.ts';

/** A wallet of the game, which stakes for the bots. */
export interface Purse {
  /** Its address. A new one takes over when the money runs out. */
  readonly wallet: string;
  /** Pays for a place that was promised to this address. Resolves once the stake is on the chain. */
  stake(seat: Seat): Promise<void>;
}

/** With less than this many stakes left, a new wallet takes over. */
const LOW = 10n;

export interface PurseOptions {
  account: Account;
  chain: StellarChain;
  /** What a stake costs. */
  stake: bigint;
  /** Fills an account that does not exist yet with test money. */
  fund: (key: Keypair) => Promise<void>;
  /** Remembers a new key for the next start. */
  keep: (key: Keypair) => void;
}

export class StellarPurse implements Purse {
  private readonly options: PurseOptions;
  private account: Account;

  constructor(options: PurseOptions) {
    this.options = options;
    this.account = options.account;
  }

  get wallet() {
    return this.account.key.publicKey();
  }

  async stake(seat: Seat) {
    try {
      await this.account.submit(this.options.chain.stakeCall(this.wallet, seat));
    } finally {
      // For the next stake. This one does not wait for it.
      void this.refill();
    }
  }

  /** The faucet of the test network fills an account only once, so one that runs low is given up. */
  async refill() {
    const { stake, fund, keep } = this.options;
    const { server, passphrase, key } = this.account;
    try {
      const entry = await server.getAccountEntry(this.wallet).catch(() => null);
      if (!entry) return await fund(key);
      if (entry.balance >= stake * LOW) return;
      const fresh = Keypair.random();
      await fund(fresh);
      keep(fresh);
      this.account = new Account(server, passphrase, fresh);
    } catch (error) {
      console.warn('[server] Could not fill the wallet of the bots:', String(error).slice(0, 200));
    }
  }
}
