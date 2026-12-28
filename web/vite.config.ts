import { defineConfig } from 'vite';
import { GAME_NAME } from './src/app/name.ts';

export default defineConfig({
  server: { port: 8080, strictPort: true },
  preview: { port: 8080, strictPort: true },
  build: { target: 'es2022', chunkSizeWarningLimit: 4000 },
  plugins: [{ name: 'game-name', transformIndexHtml: (html) => html.replaceAll('%GAME_NAME%', GAME_NAME) }],
});
