import { EDGE, GATES, MAP, clearing, hash, pathDistance, pondDistance, type Point, type Snapshot } from '@arena/shared';
import { css, h, say, shape } from './dom.ts';

/** Squares along one side of the map. */
const SIZE = 100;
const scale = SIZE / (EDGE * 2);
/** Place of a coordinate on the map, in squares, which are percent too. */
const at = (v: number) => (v + EDGE) * scale;

const GRASS = ['#5a7634', '#66833a'];
const PATH = ['#cfb27a', '#bfa069'];
/** From the shore to the middle. */
const POND: [number, string][] = [[0.72, '#2f6a84'], [1, '#3d7f97'], [1.12, '#c9b98a']];

function groundAt(x: number, z: number, grain: number) {
  const depth = pondDistance(x, z);
  const water = POND.find(([to]) => depth < to);
  if (water) return water[1];
  if (pathDistance(x, z) < 1.35) return PATH[Number(grain < 0.3)];
  return clearing(x, z) < 0.8 ? '#8a7a44' : GRASS[Number(grain < 0.18)];
}

/** The village as everybody knows it: ground, paths, the pond, trees, tall grass and houses. */
function drawLand() {
  const canvas = h('canvas', { width: String(SIZE), height: String(SIZE) });
  const c = canvas.getContext('2d')!;
  const dot = (x: number, z: number, color: string, size: number) => {
    c.fillStyle = color;
    c.fillRect(Math.round(at(x) - size / 2), Math.round(at(z) - size / 2), size, size);
  };
  /** Paints the squares inside a turned shape around a spot. */
  const patch = (p: Point & { sin: number; cos: number }, color: (u: number, v: number, i: number, j: number) => string | null) => {
    for (let j = 0; j < SIZE; j++) {
      for (let i = 0; i < SIZE; i++) {
        const [x, z] = [(i + 0.5) / scale - EDGE - p.x, (j + 0.5) / scale - EDGE - p.z];
        const paint = color(x * p.cos - z * p.sin, x * p.sin + z * p.cos, i, j);
        if (!paint) continue;
        c.fillStyle = paint;
        c.fillRect(i, j, 1, 1);
      }
    }
  };
  patch({ x: 0, z: 0, sin: 0, cos: 1 }, (x, z, i, j) => groundAt(x, z, hash(i, j)));
  for (const p of MAP.props) {
    if (p.kind !== 'tree' && p.kind !== 'fir') continue;
    dot(p.x + 0.5, p.z + 1, '#24391d', 3);
    dot(p.x, p.z, p.kind === 'fir' ? '#2f5a2c' : '#3f6e2f', 2);
  }
  for (const t of MAP.thickets) patch(t, (u, v, i, j) => ((u / t.rx) ** 2 + (v / t.rz) ** 2 < 1 ? ['#8fb047', '#a9c65a'][(i + j) % 2] : null));
  for (const b of MAP.buildings) patch(b, (u, v) => (Math.abs(u) <= b.hx && Math.abs(v) <= b.hz ? (v > 0 ? '#a83a22' : '#d9583a') : null));
  return canvas;
}

const GATE = 'M1 1h6v6H5V3H3v4H1z';
const ARROW = 'M10 2l6.5 15-6.5-3.500L3.500 17z';

/** Shows the own place, the three exits without telling which one is open, and the one player who is exposed. */
export class Minimap {
  private readonly me = shape('20 20', ARROW, 'self');
  private readonly rival = h('span', { class: 'rival', hidden: true });
  private readonly level = h('span', { class: 'rival-level', hidden: true });
  readonly root = h('div', { class: 'map', role: 'img', 'aria-label': 'Map of the village' }, drawLand(),
    ...GATES.map((g) => {
      const mark = h('span', { class: 'exit' }, shape('8 8', GATE));
      this.put(mark, g);
      return mark;
    }), this.rival, this.level, this.me, h('span', { class: 'north' }, 'N'));

  private put(e: HTMLElement | SVGElement, { x, z }: Point) {
    css(e, 'left', `${at(x).toFixed(2)}%`);
    css(e, 'top', `${at(z).toFixed(2)}%`);
  }

  draw(x: number, z: number, facing: number, shown: Snapshot['shown']) {
    this.put(this.me, { x, z });
    css(this.me, 'transform', `rotate(${(180 - (facing * 180) / Math.PI).toFixed(1)}deg)`);
    this.me.classList.toggle('exposed', shown?.me === true);
    const rival = shown && !shown.me ? shown : null;
    this.rival.hidden = this.level.hidden = !rival;
    if (!rival) return;
    this.put(this.rival, rival);
    this.put(this.level, rival);
    this.level.classList.toggle('below', rival.z < -EDGE * 0.8);
    say(this.level, `Lv ${rival.level}`);
  }
}
