/** Slower than this for long, in milliseconds a picture, and the game draws less. */
const SLOW = 1000 / 50;
const WINDOW_MS = 1000;
/** Pictures right after a change are slow because of the change itself. */
const SETTLE_MS = 600;
/** A longer gap than this means that the page was hidden, not that drawing took so long. */
const GAP_MS = 1500;
/** A step has helped if a picture takes less than this share of the time before. */
const HELPED = 0.9;

/**
 * Watches how fast the pictures come and walks down a list of ever cheaper ways to draw them. If two
 * steps in a row change nothing, it goes back and compares once more, because the player may have come
 * to a fuller place meanwhile. If the cheaper way is really no faster, then something else is slow,
 * like a browser that saves power, and the better picture stays.
 */
export class Pace {
  private step: number;
  /** The last step that helped, and the time a picture took there. */
  private good: number;
  private time = Infinity;
  /** A step that seemed not to help, while the one before is measured again. */
  private doubted: { step: number; time: number } | null = null;
  private slowWindows = 0;
  private done = false;
  private frames: number[] = [];
  private last = 0;
  private since = 0;

  constructor(private readonly steps: number, start = 0) {
    this.step = this.good = start;
  }

  /** Called for every picture. Returns the step to draw with from now on, if it changes. */
  frame(now: number): number | null {
    const took = now - this.last;
    this.last = now;
    if (took > GAP_MS || !this.since) {
      this.begin(now + SETTLE_MS);
      return null;
    }
    if (this.done || now < this.since) return null;
    this.frames.push(took);
    if (now - this.since < WINDOW_MS) return null;
    // Without the slowest ones: a hiccup is not a slow computer.
    const kept = this.frames.sort((a, b) => a - b).slice(0, Math.ceil(this.frames.length * 0.9));
    this.begin(now);
    return this.judge(kept.reduce((a, b) => a + b, 0) / kept.length, now);
  }

  private begin(since: number) {
    this.since = since;
    this.frames = [];
  }

  private judge(took: number, now: number): number | null {
    if (took < SLOW) {
      this.good = this.step;
      this.doubted = null;
      this.slowWindows = 0;
      return null;
    }
    if (++this.slowWindows < 2) return null;
    this.slowWindows = 0;
    const { doubted } = this;
    if (doubted) {
      this.doubted = null;
      this.done = doubted.time >= took * HELPED;
      return this.done ? null : this.go((this.good = doubted.step), now);
    }
    const last = this.step === this.steps - 1;
    if (this.step === this.good || took < this.time * HELPED) {
      this.good = this.step;
      this.time = took;
      this.done = last;
    } else if (last || this.step - this.good > 1) {
      this.doubted = { step: this.step, time: took };
      return this.go(this.good, now);
    }
    return this.done ? null : this.go(this.step + 1, now);
  }

  private go(step: number, now: number) {
    this.step = step;
    this.begin(now + SETTLE_MS);
    return step;
  }
}
