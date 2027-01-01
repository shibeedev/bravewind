import { Keypair, contract, rpc } from '@stellar/stellar-sdk';
import { IndexedDBStorage, SmartAccountErrorCode, SmartAccountKit, type SmartAccountError } from 'smart-account-kit';
import type { PublicConfig, Seat } from '@arena/shared';
import { SERVER_URL, relay } from './api.ts';
import { GAME_NAME } from './name.ts';
import { PROFILE, recall, remember } from './store.ts';
import { allowInVarial, varialAddress } from './varial.ts';

/** Wallet contracts that are already on the test network. */
const WALLET_CODE = 'c514d35ea67eaea9bfc1fb3327854c0c06111bc1ddebd4fe217c504c1004b9e1';
const PASSKEY_VERIFIER = 'CC7EKIHQP3TN4CARQDND6CEOY2UXLWWC2X5GHTD5NLAT7BG5GPZIOM3F';
const FRIENDBOT = 'https://friendbot.stellar.org';
/** An ordinary account that does not exist yet has no balance to ask for. */
const NO_ACCOUNT = /Error\(Contract, #6\)/;
/** An ordinary account has to keep a little for itself, more with every asset it holds. */
const SPARE = 50_000_000n;
/** How many ledgers a signature from Varial stays good: a little longer than the place it pays for. */
const SIGNATURE_LEDGERS = 72;

interface OnChain {
  room: bigint;
  owner: string;
  balance: bigint;
  /** Missing in contracts from before it was recorded. */
  since?: bigint;
  status: { tag: 'Alive' | 'Loose' | 'Closed' | 'Owed' };
}
interface EscrowCalls {
  stake(args: { player: string; room: bigint; character: bigint; until: bigint; seat: string }): Promise<contract.AssembledTransaction<null>>;
  reclaim(args: { character: bigint }): Promise<contract.AssembledTransaction<null>>;
  character(args: { character: bigint }): Promise<contract.AssembledTransaction<OnChain | undefined>>;
  room(args: { room: bigint }): Promise<contract.AssembledTransaction<{ last_seen: bigint } | undefined>>;
  config(): Promise<contract.AssembledTransaction<{ silence: bigint; longest?: bigint }>>;
}

interface TokenCalls {
  balance(args: { id: string }): Promise<contract.AssembledTransaction<bigint>>;
}

/** The stake was signed and may be on its way, but nobody could say whether it arrived. */
export class Unsure extends Error {}

const signedAlready = (error: SmartAccountError) =>
  (error.code === SmartAccountErrorCode.TRANSACTION_SUBMISSION_FAILED || error.code === SmartAccountErrorCode.TRANSACTION_TIMEOUT) &&
  !/failed on-chain/.test(error.message);

/** `unknown`: the chain has never seen this character, or not yet. */
export type ChainRecord =
  | { state: 'unknown' | 'closed' }
  /**
   * `freeAt`: when the owner may take the money back alone, in milliseconds. `sureAt`: when that holds
   * even if the server goes on reporting. Infinity in contracts from before that rule.
   * `owed`: the wallet refused the payment, so it can be taken at any time.
   */
  | { state: 'held'; balance: bigint; loose: boolean; owed: boolean; freeAt: number; sureAt: number };

export type Signer = 'passkey' | 'varial';

/**
 * The player's Stellar wallet. Usually a contract that only opens with a passkey, the fingerprint or
 * face unlock of the device. Or the account the player already has in the Varial extension. Either way
 * the key is never sent to the game.
 */
export class Wallet {
  address: string | null = null;
  signer: Signer = 'passkey';
  private readonly kit: SmartAccountKit;
  /** Renewed by the game: a server can move on to a new contract while the page is open. */
  config: PublicConfig;
  private escrows = new Map<string, Promise<EscrowCalls>>();
  private token: Promise<TokenCalls> | null = null;
  private confirmed = () => {};
  /** The passkey session. It is only needed to sign, so nothing else waits for it. */
  private session: Promise<boolean> = Promise.resolve(false);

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
    const passkeys = this.kit['webAuthn'];
    const ask = passkeys.startAuthentication;
    passkeys.startAuthentication = async (options: Parameters<typeof ask>[0]) => {
      const answer = await ask(options);
      this.confirmed();
      return answer;
    };
    void this.calls().catch(() => {});
  }

  /** Comes back silently when this browser was signed in before. Works while the network does not. */
  restore(): boolean {
    this.address = recall<string>('wallet');
    this.signer = recall<Signer>('signer') ?? 'passkey';
    if (this.address && this.signer === 'passkey') this.session = this.kit.connectWallet().then((found) => found?.contractId === this.address, () => false);
    return this.address !== null;
  }

  private signedIn(address: string, signer: Signer = 'passkey') {
    this.address = address;
    this.signer = signer;
    this.session = Promise.resolve(true);
    remember('wallet', address);
    remember('signer', signer);
  }

  /** Makes a new, empty wallet. */
  async create(): Promise<void> {
    const made = await this.kit.createWallet(GAME_NAME, `Player ${new Date().toISOString().slice(0, 16).replace('T', ' ')}`, { autoSubmit: true });
    if (made.submitResult && !made.submitResult.success) throw new Error(made.submitResult.error.message);
    this.signedIn(made.contractId);
  }

  /** Signs in with a passkey that already exists, for instance one synced from another device. */
  async signIn(): Promise<void> {
    const found = await this.kit.connectWallet({ prompt: true });
    if (!found) throw new Error('No wallet was found for this passkey.');
    this.signedIn(found.contractId);
  }

  /** Plays with the player's own account in Varial. */
  async connectVarial(): Promise<void> {
    this.signedIn(await varialAddress(), 'varial');
  }

  /** What the faucet of the test network gives, in XLM. The account that carries it to a passkey wallet keeps a little. */
  get faucetGives() {
    return this.signer === 'varial' ? '10,000' : '9,995';
  }
  /** Whether this much is enough for a stake. */
  affords(balance: bigint) {
    return balance >= BigInt(this.config.stake) + (this.signer === 'varial' ? SPARE : 0n);
  }

  /** Takes test money from the faucet of the test network. */
  async fill() {
    await this.open();
    const { address, signer } = this;
    // 400: it has plenty already.
    const filled = signer === 'varial'
      ? await fetch(`${FRIENDBOT}?addr=${address}`).then(({ ok, status }) => ok || status === 400)
      : (await this.kit.fundWallet(this.config.tokenId)).success;
    if (!filled) throw new Error('The test network could not fill your wallet. Try again in a minute.');
  }

  /** Asks for the passkey again if the browser has forgotten the session. */
  private async open() {
    if (this.signer !== 'passkey' || (await this.session)) return;
    const found = await this.kit.connectWallet({ contractId: this.address!, prompt: true });
    if (found?.contractId !== this.address) throw new Error('That was the passkey of another wallet. Press the button again and choose the other one.');
    this.session = Promise.resolve(true);
  }

  /** Everything a stake needs besides the player's consent. `filling`: called when it takes longer. */
  async prepare(filling: () => void): Promise<void> {
    await this.open();
    if (this.affords(await this.balance())) return;
    filling();
    await this.fill();
  }

  async signOut() {
    remember('wallet', null);
    this.address = null;
    if (this.signer === 'passkey') await this.kit.disconnect();
  }

  async balance(): Promise<bigint> {
    const { address } = this;
    if (!address) return 0n;
    const { tokenId, rpcUrl, networkPassphrase } = this.config;
    this.token ??= contract.Client.from<TokenCalls>({ contractId: tokenId, rpcUrl, networkPassphrase });
    this.token.catch(() => (this.token = null));
    const token = await this.token;
    const answer = await token.balance({ id: address });
    try {
      return answer.result;
    } catch (error) {
      if (NO_ACCOUNT.test(String(error))) return 0n;
      throw error;
    }
  }

  private calls(contractId = this.config.contractId): Promise<EscrowCalls> {
    const { rpcUrl, networkPassphrase } = this.config;
    const known = this.escrows.get(contractId) ?? contract.Client.from<EscrowCalls>({ contractId, rpcUrl, networkPassphrase });
    this.escrows.set(contractId, known);
    // Asked again next time when the network was away.
    known.catch(() => this.escrows.delete(contractId));
    return known;
  }

  /** The only thing a player ever confirms: putting the stake into a room. Needs `prepare` first. */
  async stake({ room, character, until, permit }: Seat, confirmed: () => void): Promise<void> {
    const place = { room: BigInt(room), character: BigInt(character), until: BigInt(until), seat: permit };
    if (this.signer === 'varial') return this.stakeWithVarial(place, confirmed);
    const escrow = await this.calls();
    const tx = await escrow.stake({ player: this.address!, ...place });
    this.confirmed = confirmed;
    const sent = await this.kit.signAndSubmit(tx).catch((error: Error) => {
      throw new Unsure(error.message);
    }).finally(() => (this.confirmed = () => {}));
    if (!sent.success) throw signedAlready(sent.error) ? new Unsure(sent.error.message) : sent.error;
  }

  private async stakeWithVarial(place: { room: bigint; character: bigint; until: bigint; seat: string }, confirmed: () => void) {
    const address = this.address!;
    const tx = await (await this.calls()).stake({ player: address, ...place });
    const { sequence } = await new rpc.Server(this.config.rpcUrl).getLatestLedger();
    await tx.signAuthEntries({ address, expiration: sequence + SIGNATURE_LEDGERS, signAuthEntry: (entry) => allowInVarial(entry, address) });
    confirmed();
    const [call] = tx.built!.operations;
    if (call.type !== 'invokeHostFunction') throw new Error('This is not a contract call.');
    // From here on the stake may arrive, whatever happens to the answer.
    try {
      const hash = await relay(call.func.toXdr('base64'), (call.auth ?? []).map((entry) => entry.toXdr('base64')));
      const sent = await new rpc.Server(this.config.rpcUrl).pollTransaction(hash, { attempts: 30 });
      if (sent.status !== rpc.Api.GetTransactionStatus.SUCCESS) throw new Error(`The stake is not on record: ${sent.status}`);
    } catch (error) {
      throw new Unsure(String(error));
    }
  }

  /** What the chain has on record for a character, in the contract its stake went to. */
  async record(character: string, contractId?: string): Promise<ChainRecord> {
    const escrow = await this.calls(contractId);
    const { result: entry } = await escrow.character({ character: BigInt(character) });
    if (!entry) return { state: 'unknown' };
    if (entry.status.tag === 'Closed') return { state: 'closed' };
    if (entry.status.tag === 'Owed') return { state: 'held', balance: entry.balance, loose: false, owed: true, freeAt: 0, sureAt: 0 };
    const [room, config] = await Promise.all([escrow.room({ room: entry.room }), escrow.config()]);
    const { silence, longest } = config.result;
    const sureAt = entry.since && longest ? Number(entry.since + longest) * 1000 : Infinity;
    const freeAt = Math.min(Number((room.result?.last_seen ?? 0n) + silence) * 1000, sureAt);
    return { state: 'held', balance: entry.balance, loose: entry.status.tag === 'Loose', owed: false, freeAt, sureAt };
  }

  /**
   * Takes the recorded money back without the match server. A throwaway test account pays the
   * network fee, because the server that normally does is the one that is gone.
   */
  async reclaim(character: string, contractId = this.config.contractId): Promise<string> {
    const { rpcUrl, networkPassphrase } = this.config;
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
