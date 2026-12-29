// One command for the whole game: the match server and the web page.
//   node scripts/start.mjs         builds the page and serves it
//   node scripts/start.mjs --dev   serves it from source and reloads on changes
//   node scripts/start.mjs --lan   also lets other computers of the local network in
import { fork, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { hostname } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const vite = path.join(root, 'node_modules/vite/bin/vite.js');
const dev = process.argv.includes('--dev');
const lan = process.argv.includes('--lan');
const PAGE = 'http://localhost:8080';
/** Passkeys belong to a name. They do not work on a bare IP address. */
const LAN_PAGE = `http://${hostname().toLowerCase()}.local:8080`;

const fail = (text) => {
  console.error(`\n${text}\n`);
  process.exit(1);
};
if (Number(process.versions.node.split('.')[0]) < 24) fail(`This needs Node.js 24 or newer. You have ${process.versions.node}.`);
if (!existsSync(vite)) fail('Run "npm install" first.');

if (!dev) {
  console.log('Building the page…');
  const built = spawnSync(process.execPath, [vite, 'build', 'web', '--logLevel', 'warn'], { cwd: root, stdio: 'inherit' });
  if (built.status !== 0) fail('The page could not be built.');
}

const web = fork(vite, [dev ? 'dev' : 'preview', 'web', '--logLevel', 'warn', ...(lan ? ['--host'] : [])], { cwd: root });
// Detached, or Windows ends the server together with this window, before it gave the money back.
const server = fork(path.join(root, 'server/src/main.ts'), [], { cwd: root, stdio: ['ignore', 'pipe', 'pipe', 'ipc'], detached: true, windowsHide: true });
server.stderr.pipe(process.stderr);
server.stdout.on('data', (chunk) => {
  process.stdout.write(chunk);
  if (String(chunk).includes('Ready on port')) {
    const others = `\nOther computers  ${LAN_PAGE}\n  Browsers allow passkeys only on safe pages. Once on each of them: open\n  chrome://flags/#unsafely-treat-insecure-origin-as-secure, enter that address, choose Enabled, relaunch.`;
    console.log(`\nPlay at        ${PAGE}\nSecond player  ${PAGE}/?player=2${lan ? others : ''}\nStop with Ctrl+C. Everybody in a match gets the money back first.\n`);
  }
});

let stopping = false;
/** The server is asked to stop, not killed: it returns all money of running matches first. */
function stop() {
  if (stopping) return;
  stopping = true;
  web.kill();
  if (server.connected) server.send('stop');
}
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
web.on('exit', (code) => {
  if (!stopping) console.error(`The page stopped (${code}). Is port 8080 already in use?`);
  stop();
});
server.on('exit', (code) => {
  if (!stopping) console.error(`The match server stopped (${code}). Is port 2567 already in use?`);
  stopping = true;
  web.kill();
  process.exitCode = code ?? 1;
});
