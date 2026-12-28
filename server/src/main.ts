import { createServer } from 'node:http';
import path from 'node:path';
import { prepareMoney, settings, STAKE } from './config.ts';
import { startGame } from './game.ts';
import { Journal } from './money/journal.ts';
import { Keeper } from './money/keeper.ts';
import { giveBackOldMoney } from './money/recovery.ts';
import { Relay } from './rooms/relay.ts';

const log = (line: string) => console.log(`[server] ${line}`);

const money = await prepareMoney(log);
const journal = new Journal(path.join(settings.dataDir, 'journal.db'));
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
  relay: (request) => relay.send(request),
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
});
log(`Escrow contract ${money.chain.contractId}`);
log(`Ready on port ${settings.port}`);

let stopping = false;
async function stop() {
  if (stopping) process.exit(1);
  stopping = true;
  log('Stopping: giving back all money of running matches. Press Ctrl+C again to skip.');
  await game.stop();
  process.exit(0);
}
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
process.on('message', (m) => m === 'stop' && void stop());
