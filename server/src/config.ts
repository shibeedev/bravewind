import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { Asset, Keypair, Networks, hash, rpc } from '@stellar/stellar-sdk';
import { RULES } from '@arena/shared';
import { StellarPurse } from './money/purse.ts';
import { Account, StellarChain, deploy } from './money/stellar.ts';

const here = import.meta.dirname;
export const STROOPS = 10_000_000n;
export const STAKE = BigInt(RULES.stakeXlm) * STROOPS;
/** Seconds of silence after which the contract lets everybody take their money back. */
const SILENCE = 600n;
/** Seconds after a stake when it does so in any case. The match ends well before, see RULES.staySeconds. */
const LONGEST = 7200n;

export const settings = {
  port: Number(process.env.PORT ?? 2567),
  dataDir: process.env.DATA_DIR ?? path.join(here, '../data'),
  rpcUrl: process.env.RPC_URL ?? 'https://soroban-testnet.stellar.org',
  friendbot: 'https://friendbot.stellar.org',
  channelsUrl: 'https://channels.openzeppelin.com/testnet',
  passphrase: Networks.TESTNET as string,
  explorer: 'https://stellar.expert/explorer/testnet',
};

/** Kept in the data folder, which is never committed. */
interface Secrets {
  operator: string;
  sponsor: string;
  /** Stakes for the bots. Missing in files from before there were any. */
  bot?: string;
  contractId: string | null;
  /** Hash of the code that contract runs. */
  code?: string;
  channelsKey: string | null;
}

export interface Money {
  chain: StellarChain;
  operator: Account;
  /** Pays network fees when the public service is away. */
  sponsor: Account;
  purse: StellarPurse;
  tokenId: string;
  channelsKey: string | null;
}

const file = () => path.join(settings.dataDir, 'secrets.json');

function save(secrets: Secrets) {
  mkdirSync(settings.dataDir, { recursive: true });
  writeFileSync(`${file()}.new`, JSON.stringify(secrets, null, 2), { mode: 0o600 });
  renameSync(`${file()}.new`, file());
}

function load(): Secrets {
  try {
    return JSON.parse(readFileSync(file(), 'utf8'));
  } catch (error) {
    // Only a missing file is a first start. A damaged one must not cost us the keys of running matches.
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    return { operator: Keypair.random().secret(), sponsor: Keypair.random().secret(), contractId: null, channelsKey: null };
  }
}

async function fund(server: rpc.Server, key: Keypair) {
  try {
    await server.getAccount(key.publicKey());
  } catch {
    const answer = await fetch(`${settings.friendbot}?addr=${key.publicKey()}`);
    if (!answer.ok) throw new Error(`Friendbot did not fund ${key.publicKey()}: ${answer.status}`);
  }
}

async function channelsKey(): Promise<string | null> {
  try {
    const answer = await fetch(`${settings.channelsUrl}/gen`, { signal: AbortSignal.timeout(10_000) });
    return ((await answer.json()) as { apiKey?: string }).apiKey ?? null;
  } catch {
    return null;
  }
}

/**
 * Gets everything ready that touches the chain. The first start creates the accounts, funds them
 * with test money and deploys an own copy of the contract. Later starts reuse them, until the code
 * of the contract changes. `leave` then empties the old one, before it is forgotten.
 */
export async function prepareMoney(log: (line: string) => void, leave: (old: StellarChain) => Promise<void>): Promise<Money> {
  const secrets = load();
  // Every payment waits for the one before it, so a call that hangs must not hold them all up.
  const server = new rpc.Server(settings.rpcUrl, { timeout: 10_000 });
  const operator = new Account(server, settings.passphrase, Keypair.fromSecret(process.env.OPERATOR_SECRET ?? secrets.operator));
  const sponsor = new Account(server, settings.passphrase, Keypair.fromSecret(secrets.sponsor));
  secrets.bot ??= Keypair.random().secret();
  const tokenId = Asset.native().contractId(settings.passphrase);
  await Promise.all([fund(server, operator.key), fund(server, sponsor.key)]);
  const wasm = readFileSync(path.join(here, '../escrow.wasm'));
  const code = Buffer.from(hash(wasm)).toString('hex');
  let contractId = process.env.CONTRACT_ID ?? (secrets.code === code ? secrets.contractId : null);
  if (!contractId) {
    if (secrets.contractId) {
      log('The escrow contract has changed: giving back what the old one still holds');
      await leave(new StellarChain(operator, secrets.contractId));
    }
    log('Deploying the escrow contract to the Stellar test network, about 20 seconds');
    contractId = await deploy(operator, wasm, { token: tokenId, feeTo: operator.key.publicKey(), stake: STAKE, silence: SILENCE, longest: LONGEST });
    Object.assign(secrets, { contractId, code });
  }
  secrets.channelsKey ??= await channelsKey();
  save(secrets);
  const chain = new StellarChain(operator, contractId);
  const purse = new StellarPurse({
    account: new Account(server, settings.passphrase, Keypair.fromSecret(secrets.bot)),
    chain,
    stake: STAKE,
    fund: (key) => fund(server, key),
    keep(key) {
      secrets.bot = key.secret();
      save(secrets);
    },
  });
  // Without money for the bots there is just no bot, so nobody waits for this.
  void purse.refill();
  return { chain, operator, sponsor, purse, tokenId, channelsKey: secrets.channelsKey };
}
