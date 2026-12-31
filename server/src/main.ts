import { createServer } from 'node:http';
import path from 'node:path';
import { RULES } from '@arena/shared';
import { prepareMoney, settings, STAKE } from './config.ts';
import { startGame } from './game.ts';
import { Journal } from './money/journal.ts';
import { Keeper } from './money/keeper.ts';
import { giveBackLateStakes, giveBackOldMoney } from './money/recovery.ts';
import { Relay } from './rooms/relay.ts';

const DAY = 24 * 60 * 60_000;
const log = (line: string) => console.log(`[server] ${line}`);

/** Says what is wrong and ends. */
const fail = (error: Error): never => {
  log(`Cannot start: ${error.message}`);
  process.exit(1);
};

const journal = open();
const money = await prepareMoney(log, async (old) => {
  const last = new Keeper(old, journal);
  await giveBackOldMoney(old, journal, last, log);
  await giveBackLateStakes(old, journal, last, () => false);
  await last.idle();
}).catch(fail);
/**
 * An empty report pays the rent for the contract's storage. Otherwise a player's stake would have to,
 * at a hundred times its usual cost.
 */
const payRent = () => money.chain.settle([]);
await payRent().catch(fail);
setInterval(() => void payRent().catch((error) => log(`Could not pay the rent of the contract: ${error.message}`)), DAY).unref();

const keeper = new Keeper(money.chain, journal);
await giveBackOldMoney(money.chain, journal, keeper, log);
const relay = new Relay(money);

const game = await startGame({
  http: createServer(),
  port: settings.port,
  chain: money.chain,
  journal,
  keeper,
  stake: STAKE,
  relay: (request, seat) => relay.send(request, seat),
  bot: { purse: money.purse, after: RULES.botAfterSeconds * 1000, joins: RULES.botJoinsSeconds * 1000 },
  config: {
    contractId: money.chain.contractId,
    tokenId: money.tokenId,
    stake: STAKE.toString(),
    feeBps: 500,
    rpcUrl: settings.rpcUrl,
    networkPassphrase: settings.passphrase,
    explorer: settings.explorer,
    operator: money.operator.key.publicKey(),
  },
}).catch(fail);
log(`Escrow contract ${money.chain.contractId}`);
log(`Ready on port ${settings.port}`);

/** Also keeps a second server away from this data folder. */
function open() {
  try {
    return new Journal(path.join(settings.dataDir, 'journal.db'));
  } catch (error) {
    return fail(error as Error);
  }
}

let stoppingSince = 0;
async function stop() {
  if (stoppingSince) {
    // One Ctrl+C can arrive twice: from the console and from the script that started us.
    if (Date.now() - stoppingSince > 2000) process.exit(1);
    return;
  }
  stoppingSince = Date.now();
  log('Stopping: giving back all money of running matches. Press Ctrl+C again to skip.');
  await game.stop();
  process.exit(0);
}
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
process.on('message', (m) => m === 'stop' && void stop());
// The script that started us is gone, and with it whoever read our output. Nothing may keep us from giving the money back.
process.on('disconnect', stop);
for (const output of [process.stdout, process.stderr]) output.on('error', () => {});
