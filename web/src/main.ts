import '@fontsource/vt323';
import './ui/style.css';
import { Game } from './app/game.ts';
import { recall, remember } from './app/store.ts';
import { Theatre } from './scene/theatre.ts';
import type { Quality } from './scene/stage.ts';
import { noticeScreen } from './ui/screens.ts';

const host = document.getElementById('app')!;
const options = new URLSearchParams(location.search);

try {
  host.replaceChildren(noticeScreen('Loading the village', 'This takes a few seconds the first time.'));
  await document.fonts.load('20px VT323');
  const theatre = await Theatre.open(
    document.getElementById('scene') as HTMLCanvasElement, recall<Quality>('quality') ?? 'high', options.has('webgl'),
  );
  theatre.onQuality = (quality) => remember('quality', quality);
  const game = new Game(theatre, host);
  // For tests in the browser. A built page does not have it.
  if (import.meta.env.DEV) Object.assign(window, { game });
  await game.start();
} catch (error) {
  console.error(error);
  host.replaceChildren(noticeScreen('The game cannot run here', 'It needs a browser with WebGPU or WebGL 2. A current Chrome, Edge, Firefox or Safari will do.'));
}
