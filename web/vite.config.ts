import { defineConfig } from 'vite';
import { GAME_NAME } from './src/app/name.ts';

export default defineConfig({
  // Names that end in .local exist only inside a local network.
  server: { port: 8080, strictPort: true, allowedHosts: ['.local'] },
  preview: { port: 8080, strictPort: true, allowedHosts: ['.local'] },
  build: { target: 'es2022', chunkSizeWarningLimit: 4000 },
  plugins: [{ name: 'game-name', transformIndexHtml: (html) => html.replaceAll('%GAME_NAME%', GAME_NAME) }],
});
