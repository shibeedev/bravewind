import { Keypair, contract, rpc } from '@stellar/stellar-sdk';
import { IndexedDBStorage, SmartAccountKit } from 'smart-account-kit';
import type { PublicConfig } from '@arena/shared';
import { SERVER_URL } from './api.ts';
import { GAME_NAME } from './name.ts';
import { PROFILE } from './store.ts';

/** Wallet contracts that are already on the test network. */
const WALLET_CODE = 'c514d35ea67eaea9bfc1fb3327854c0c06111bc1ddebd4fe217c504c1004b9e1';
const PASSKEY_VERIFIER = 'CC7EKIHQP3TN4CARQDND6CEOY2UXLWWC2X5GHTD5NLAT7BG5GPZIOM3F';
const FRIENDBOT = 'https://friendbot.stellar.org';

interface OnChain {
  room: bigint;
  owner: string;
  balance: bigint;
  status: { tag: 'Alive' | 'Loose' | 'Closed' };
}
interface EscrowCalls {
  stake(args: { player: string; room: bigint; character: bigint }): Promise<contract.AssembledTransaction<null>>;
  reclaim(args: { character: bigint }): Promise<contract.AssembledTransaction<null>>;
  character(args: { character: bigint }): Promise<contract.AssembledTransaction<OnChain | undefined>>;
  room(args: { room: bigint }): Promise<contract.AssembledTransaction<{ last_seen: bigint } | undefined>>;
  config(): Promise<contract.AssembledTransaction<{ silence: bigint }>>;
}

/**
 * The player's Stellar wallet: a contract that only opens with a passkey, the fingerprint or face
 * unlock of the device. The key never leaves the device and is never sent to the game.
 */
export class Wallet {
  address: string | null = null;
  private readonly kit: SmartAccountKit;
  private readonly config: PublicConfig;
  private escrow: Promise<EscrowCalls> | null = null;

  constructor(config: PublicConfig) {
    this.config = config;
    this.kit = new SmartAccountKit({
      rpcUrl: config.rpcUrl,
      networkPassphrase: config.networkPassphrase,
      accountWasmHash: WALLET_CODE,
      webauthnVerifierAddress: PASSKEY_VERIFIER,
      relayerUrl: `${SERVER_URL}/api/relay`,
      rpName: GAME_NAME,
      storage: new IndexedDBStorage(PROFILE),
    });
  }

  /** Comes back silently when this browser was signed in before. */
  async restore(): Promise<boolean> {
    const found = await this.kit.connectWallet().catch(() => null);
    this.address = found?.contractId ?? null;
    return this.address !== null;
  }

  /** Makes a new wallet and fills it with test money. */
  async create(): Promise<void> {
    const made = await this.kit.createWallet(GAME_NAME, `Player ${new Date().toISOString().slice(0, 16).replace('T', ' ')}`, {
      autoSubmit: true,
      autoFund: true,
      nativeTokenContract: this.config.tokenId,
    });
    if (made.submitResult && !made.submitResult.success) throw new Error(made.submitResult.error.message);
    this.address = made.contractId;
  }

  /** Signs in with a passkey that already exists, for instance one synced from another device. */
  async signIn(): Promise<void> {
    const found = await this.kit.connectWallet({ prompt: true });
    if (!found) throw new Error('No wallet was found for this passkey.');
    this.address = found.contractId;
  }

  async signOut() {
    await this.kit.disconnect();
    this.address = null;
  }

  async balance(): Promise<bigint> {
    if (!this.address) return 0n;
    const token = await contract.Client.from<{ balance(args: { id: string }): Promise<contract.AssembledTransaction<bigint>> }>({
      contractId: this.config.tokenId, rpcUrl: this.config.rpcUrl, networkPassphrase: this.config.networkPassphrase,
    });
    return (await token.balance({ id: this.address })).result;
  }

  private calls(): Promise<EscrowCalls> {
    const { contractId, rpcUrl, networkPassphrase } = this.config;
    this.escrow ??= contract.Client.from<EscrowCalls>({ contractId, rpcUrl, networkPassphrase });
    return this.escrow;
  }

  /** The only thing a player ever confirms: putting the stake into a room. Returns the transaction. */
  async stake(room: string, character: string): Promise<string> {
    const escrow = await this.calls();
    const tx = await escrow.stake({ player: this.address!, room: BigInt(room), character: BigInt(character) });
    const sent = await this.kit.signAndSubmit(tx);
    if (!sent.success) throw new Error(sent.error.message);
    return sent.hash;
  }

  /** What the chain has on record for a character, and when its owner may take it back alone. */
  async record(character: string) {
    const escrow = await this.calls();
    const { result: entry } = await escrow.character({ character: BigInt(character) });
    if (!entry || entry.status.tag === 'Closed') return null;
    const [room, config] = await Promise.all([escrow.room({ room: entry.room }), escrow.config()]);
    return { balance: entry.balance, freeAt: Number((room.result?.last_seen ?? 0n) + config.result.silence) * 1000 };
  }

  /**
   * Takes the recorded money back without the match server. A throwaway test account pays the
   * network fee, because the server that normally does is the one that is gone.
   */
  async reclaim(character: string): Promise<string> {
    const { contractId, rpcUrl, networkPassphrase } = this.config;
    const payer = Keypair.random();
    const funded = await fetch(`${FRIENDBOT}?addr=${payer.publicKey()}`);
    if (!funded.ok) throw new Error('The test network could not pay the fee. Try again in a minute.');
    const escrow = await contract.Client.from<EscrowCalls>({
      contractId, rpcUrl, networkPassphrase, publicKey: payer.publicKey(), ...contract.basicNodeSigner(payer, networkPassphrase),
    });
    const tx = await escrow.reclaim({ character: BigInt(character) });
    const sent = await tx.signAndSend();
    const hash = sent.sendTransactionResponse?.hash;
    if (!hash || sent.getTransactionResponse?.status !== rpc.Api.GetTransactionStatus.SUCCESS) throw new Error('Stellar refused the request.');
    return hash;
  }
}
