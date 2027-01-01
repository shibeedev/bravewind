import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { defineConfig, type HtmlTagDescriptor } from 'vite';
import { GAME_NAME } from './src/app/name.ts';

const files = path.join(import.meta.dirname, 'public');
const inFolder = (folder: string) => readdirSync(path.join(files, folder), { recursive: true, withFileTypes: true })
  .filter((entry) => entry.isFile())
  .map((entry) => path.relative(files, path.join(entry.parentPath, entry.name)).replaceAll('\\', '/'))
  .sort();
const hash = createHash('sha256');
for (const file of ['models', 'music', 'sounds'].flatMap(inFolder)) hash.update(file).update(readFileSync(path.join(files, file)));
const version = hash.digest('hex').slice(0, 10);

export default defineConfig(({ command }) => ({
  // Names that end in .local exist only inside a local network.
  server: { port: 8080, strictPort: true, allowedHosts: ['.local'] },
  preview: { port: 8080, strictPort: true, allowedHosts: ['.local'] },
  build: { target: 'es2022', chunkSizeWarningLimit: 4000 },
  define: { 'import.meta.env.VITE_FILES': JSON.stringify(version) },
  plugins: [{
    name: 'game-page',
    transformIndexHtml(html, { bundle }) {
      const server = process.env.VITE_SERVER_URL;
      const fonts = Object.keys(bundle ?? {}).filter((name) => /-latin-400-normal-.*\.woff2$/.test(name));
      const tags: HtmlTagDescriptor[] = command === 'build' ? [
        ...(server ? [{ tag: 'link', injectTo: 'head' as const, attrs: { rel: 'preconnect', href: server, crossorigin: '' } }] : []),
        ...fonts.map((name) => ({ tag: 'link', injectTo: 'head' as const, attrs: { rel: 'preload', href: `/${name}`, as: 'font', type: 'font/woff2', crossorigin: '' } })),
        { tag: 'script', injectTo: 'head', children: `window.early={};for(const url of ${JSON.stringify(inFolder('models').map((file) => `/${file}?v=${version}`))})early[url]=fetch(url)` },
      ] : [];
      return { html: html.replaceAll('%GAME_NAME%', GAME_NAME), tags };
    },
  }],
}));
