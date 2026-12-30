import '@fontsource/jersey-15';
import '@fontsource/vt323';
import './ui/style.css';
import { Game } from './app/game.ts';
import { recall, remember } from './app/store.ts';
import { Theatre } from './scene/theatre.ts';
import type { Quality } from './scene/stage.ts';
import { accelerationSteps, noticeScreen, slowDrawing } from './ui/screens.ts';

const host = document.getElementById('app')!;
const options = new URLSearchParams(location.search);

const reload: [string, () => void] = ['Try again', () => location.reload()];

try {
  host.replaceChildren(noticeScreen('Loading the village', 'This takes a few seconds the first time.'));
  await Promise.all([document.fonts.load('20px VT323'), document.fonts.load('20px "Jersey 15"')]);
  const theatre = await Theatre.open(
    document.getElementById('scene') as HTMLCanvasElement, recall<Quality>('quality'), options.has('webgl'),
  );
  theatre.onQuality = (quality) => remember('quality', quality);
  const game = new Game(theatre, host);
  // For tests in the browser. A built page does not have it.
  if (import.meta.env.DEV) Object.assign(window, { game });
  if (!recall('unaided') && theatre.stage.unaided) slowDrawing(() => remember('unaided', true));
  await game.start();
} catch (error) {
  console.error(error);
  const draws = document.createElement('canvas').getContext('webgl2');
  const screen = draws
    ? noticeScreen('The village did not load', 'Something was cut off on the way. Your money is not affected.', reload)
    : noticeScreen('The game cannot run here', 'This browser cannot draw in 3D. A current Chrome, Edge, Firefox or Safari can, once it may use the graphics card:', reload);
  if (!draws) screen.querySelector('button')!.before(accelerationSteps());
  host.replaceChildren(screen);
}
