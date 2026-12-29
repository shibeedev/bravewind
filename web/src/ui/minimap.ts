import { EDGE, GATES, MAP, PATHS, POND, type Snapshot } from '@arena/shared';
import { h } from './dom.ts';

const SIZE = 184;
const scale = SIZE / (EDGE * 2);
const at = (v: number) => (v + EDGE) * scale;

/** The village as everybody knows it: paths, houses, the pond and the three exits. */
function drawLand() {
  const canvas = h('canvas', { width: String(SIZE), height: String(SIZE) });
  const c = canvas.getContext('2d')!;
  c.fillStyle = '#26301f';
  c.fillRect(0, 0, SIZE, SIZE);
  c.fillStyle = '#1b2417';
  for (const p of MAP.props) if (p.kind === 'tree' || p.kind === 'fir') c.fillRect(at(p.x) - 1.5, at(p.z) - 1.5, 3, 3);
  c.fillStyle = '#4f7233';
  for (const t of MAP.thickets) {
    c.beginPath();
    c.ellipse(at(t.x), at(t.z), t.rx * scale, t.rz * scale, -Math.atan2(t.sin, t.cos), 0, 7);
    c.fill();
  }
  c.strokeStyle = '#6d5e3e';
  c.lineWidth = 3;
  for (const line of PATHS) {
    c.beginPath();
    for (const [x, z] of line) c.lineTo(at(x), at(z));
    c.stroke();
  }
  c.fillStyle = '#35566a';
  c.beginPath();
  c.ellipse(at(POND.x), at(POND.z), POND.rx * scale, POND.rz * scale, 0, 0, 7);
  c.fill();
  c.fillStyle = '#a4512f';
  for (const b of MAP.buildings) {
    c.save();
    c.translate(at(b.x), at(b.z));
    c.rotate(-Math.atan2(b.sin, b.cos));
    c.fillRect(-b.hx * scale, -b.hz * scale, b.hx * 2 * scale, b.hz * 2 * scale);
    c.restore();
  }
  return canvas;
}

/** Shows the own place, the three exits without telling which one is open, and the one player who is exposed. */
export class Minimap {
  readonly root: HTMLCanvasElement;
  private readonly land = drawLand();
  private readonly c: CanvasRenderingContext2D;

  constructor() {
    this.root = h('canvas', { class: 'minimap', width: String(SIZE), height: String(SIZE), role: 'img', 'aria-label': 'Map of the village' });
    this.c = this.root.getContext('2d')!;
  }

  draw(x: number, z: number, facing: number, shown: Snapshot['shown'], time: number) {
    const { c } = this;
    c.drawImage(this.land, 0, 0);
    c.textAlign = 'center';
    c.font = '16px VT323, monospace';
    for (const g of GATES) {
      c.fillStyle = '#14100c';
      c.fillRect(at(g.x) - 6, at(g.z) - 6, 12, 12);
      c.fillStyle = '#e0bb5a';
      c.fillRect(at(g.x) - 4, at(g.z) - 4, 3, 8);
      c.fillRect(at(g.x) + 1, at(g.z) - 4, 3, 8);
      c.fillRect(at(g.x) - 4, at(g.z) - 4, 8, 3);
    }
    if (shown && !shown.me) {
      const beat = 1 + (time % 1);
      c.strokeStyle = `rgba(255,90,70,${2 - beat})`;
      c.lineWidth = 2;
      c.strokeRect(at(shown.x) - 5 * beat, at(shown.z) - 5 * beat, 10 * beat, 10 * beat);
      c.fillStyle = '#ff5a46';
      c.fillRect(at(shown.x) - 3, at(shown.z) - 3, 6, 6);
      c.lineWidth = 3;
      c.strokeStyle = '#14100c';
      const up = shown.z < -EDGE * 0.8 ? 18 : -9;
      c.strokeText(`Lv ${shown.level}`, at(shown.x), at(shown.z) + up);
      c.fillText(`Lv ${shown.level}`, at(shown.x), at(shown.z) + up);
    }
    c.save();
    c.translate(at(x), at(z));
    c.rotate(-facing);
    c.fillStyle = shown?.me ? '#ff5a46' : '#ffffff';
    c.strokeStyle = '#14100c';
    c.lineWidth = 2;
    c.beginPath();
    c.moveTo(0, 7);
    c.lineTo(5, -5);
    c.lineTo(-5, -5);
    c.closePath();
    c.stroke();
    c.fill();
    c.restore();
  }
}
