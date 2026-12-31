import type { CastSlot } from '@arena/shared';

const MOVES: Record<string, [number, number]> = {
  KeyW: [0, -1], ArrowUp: [0, -1], KeyS: [0, 1], ArrowDown: [0, 1], KeyA: [-1, 0], ArrowLeft: [-1, 0], KeyD: [1, 0], ArrowRight: [1, 0],
};
const CASTS: Record<string, CastSlot> = { KeyQ: 0, KeyE: 1, KeyR: 2, Space: 3 };
/** Shown on the skill bar, in the order of the slots. */
export const SLOT_KEYS = ['Q', 'E', 'R', 'Space'];

export interface ControlHandlers {
  cast(slot: CastSlot): void;
  pick(): void;
  drink(): void;
  zoom(steps: number): void;
  mute(): void;
  /** The key for the own numbers goes down or up. */
  stats(on: boolean): void;
}

/** Keyboard and mouse during a match. Keys are read by their place, so every layout works. */
export class Controls {
  readonly mouse = { x: innerWidth / 2, y: innerHeight / 2 };
  attack = false;
  /** Pressed since the last step, however briefly. */
  tapped = false;
  private readonly held = new Set<string>();
  private readonly stop = new AbortController();

  constructor(canvas: HTMLElement, on: ControlHandlers) {
    const { signal } = this.stop;
    addEventListener('keydown', (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const known = e.code in MOVES || e.code in CASTS || e.code === 'KeyF' || e.code === 'KeyC' || e.code === 'KeyM' || e.code === 'Tab';
      if (known) e.preventDefault();
      if (e.repeat) return;
      if (e.code in MOVES) this.held.add(e.code);
      if (e.code in CASTS) on.cast(CASTS[e.code]);
      if (e.code === 'KeyF') on.pick();
      if (e.code === 'KeyC') on.drink();
      if (e.code === 'KeyM') on.mute();
      if (e.code === 'Tab') on.stats(true);
    }, { signal });
    addEventListener('keyup', (e) => {
      this.held.delete(e.code);
      if (e.code === 'Tab') on.stats(false);
    }, { signal });
    addEventListener('blur', () => {
      this.release();
      on.stats(false);
    }, { signal });
    addEventListener('pointermove', (e) => Object.assign(this.mouse, { x: e.clientX, y: e.clientY }), { signal });
    canvas.addEventListener('pointerdown', (e) => {
      if (e.button === 0) this.attack = this.tapped = true;
    }, { signal });
    addEventListener('pointerup', (e) => {
      if (e.button === 0) this.attack = false;
    }, { signal });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault(), { signal });
    canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      on.zoom(Math.sign(e.deltaY));
    }, { signal, passive: false });
  }

  get direction(): [number, number] {
    let [x, z] = [0, 0];
    for (const code of this.held) {
      x += MOVES[code][0];
      z += MOVES[code][1];
    }
    return [Math.sign(x), Math.sign(z)];
  }

  /** Whether this step attacks. Every press counts for at least one. */
  takeAttack() {
    const on = this.attack || this.tapped;
    this.tapped = false;
    return on;
  }

  private release() {
    this.held.clear();
    this.attack = false;
  }

  close() {
    this.release();
    this.stop.abort();
  }
}
