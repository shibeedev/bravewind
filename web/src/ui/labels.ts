import type { Stage } from '../scene/stage.ts';

interface Floating {
  e: HTMLElement;
  at: [number, number, number];
  t: number;
  life: number;
  rise: number;
}
interface Pinned {
  e: HTMLElement;
  at: [number, number, number];
  seen: boolean;
}

/** Words and numbers that belong to a spot in the world. */
export class Labels {
  private readonly host: HTMLElement;
  private readonly stage: Stage;
  private floating: Floating[] = [];
  private readonly pinned = new Map<string, Pinned>();

  constructor(host: HTMLElement, stage: Stage) {
    this.host = host;
    this.stage = stage;
  }

  private make(text: string, kind: string) {
    const e = document.createElement('span');
    e.className = kind;
    e.textContent = text;
    this.host.append(e);
    return e;
  }

  /** Rises and fades. */
  float(text: string, x: number, y: number, z: number, kind: string, life = 0.8, rise = 1) {
    this.floating.push({ e: this.make(text, kind), at: [x, y, z], t: 0, life, rise });
  }

  /** Stays for as long as it is asked for every frame. */
  pin(key: string, text: string, x: number, y: number, z: number, kind: string, color = '') {
    let p = this.pinned.get(key);
    if (!p) this.pinned.set(key, (p = { e: this.make(text, kind), at: [x, y, z], seen: true }));
    if (p.e.textContent !== text) p.e.textContent = text;
    if (p.e.className !== kind) p.e.className = kind;
    if (p.e.style.color !== color) p.e.style.color = color;
    p.at = [x, y, z];
    p.seen = true;
  }

  private place(e: HTMLElement, x: number, y: number, z: number) {
    const p = this.stage.toScreen(x, y, z);
    e.style.transform = `translate(${Math.round(p.x)}px,${Math.round(p.y)}px) translate(-50%,-50%)`;
  }

  tick(dt: number) {
    for (const f of this.floating) {
      f.t += dt;
      const k = f.t / f.life;
      this.place(f.e, f.at[0], f.at[1] + f.rise * Math.min(f.t, 1) * 0.9, f.at[2]);
      f.e.style.opacity = String(k > 0.7 ? Math.max(0, (1 - k) / 0.3) : Math.min(1, f.t * 12));
      if (k >= 1) f.e.remove();
    }
    this.floating = this.floating.filter((f) => f.t < f.life);
    for (const [key, p] of this.pinned) {
      if (p.seen) this.place(p.e, ...p.at);
      else {
        p.e.remove();
        this.pinned.delete(key);
      }
      p.seen = false;
    }
  }

  clear() {
    this.host.replaceChildren();
    this.floating = [];
    this.pinned.clear();
  }
}
