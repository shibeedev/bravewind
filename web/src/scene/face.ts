import { EYE_COLORS, type Gender, type Look } from '@arena/shared';
import type { Rgb } from './mesh.ts';

type Spot = [x: number, y: number];

/** Where things are on a face picture. The right half mirrors the left. */
interface Layout {
  eyes: [Spot, Spot];
  iris: Spot;
  pupil: Spot;
  /** Everything that belongs to an eye lies below this row, nose and mouth below `mouth`. */
  lid: number;
  mouth: number;
  /** Eyebrows of the picture: above this line, which falls towards the temples. */
  arch: Spot;
  /** Where drawn eyebrows begin, and how big the whole picture is drawn. */
  brow: number;
  scale: number;
}
const LAYOUT: Record<Gender, Layout> = {
  male: { eyes: [[79, 77], [215, 77]], iris: [12, 15], pupil: [5, 7], lid: 49, mouth: 108, arch: [20, 41], brow: 22, scale: 1 },
  female: { eyes: [[104, 104], [274, 104]], iris: [16, 18], pupil: [7, 9], lid: 57, mouth: 140, arch: [30, 41], brow: 30, scale: 1.24 },
};
/** Outlines of eyebrows that are not on the picture, from the nose outwards. */
const BROW_LINES: (Spot[] | null)[] = [
  null,
  [[0, 10], [5, 2], [96, 6], [103, 16], [93, 23], [4, 19]],
  [[0, 18], [38, 3], [70, 3], [102, 17], [99, 21], [68, 10], [40, 10], [4, 21]],
];
const BROW_COLOR = '#24150e';
/** Slants, squeezes and stretches of the eyes. The second shape has a lowered lid instead. */
const EYE_FORMS: ({ slant: number; width: number; height: number } | null)[] = [
  { slant: 0, width: 1, height: 1 }, null, { slant: -0.26, width: 1, height: 0.92 }, { slant: 0, width: 1.04, height: 1.24 }, { slant: 0.24, width: 1, height: 0.92 },
];
const LID = 1;

const sheet = (width: number, height: number) => {
  const canvas = Object.assign(document.createElement('canvas'), { width, height });
  return { canvas, c: canvas.getContext('2d', { willReadFrequently: true })! };
};
const inside = (x: number, y: number, [cx, cy]: Spot, [rx, ry]: Spot) => ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 < 1;

/** Takes the picture apart into eyes, eyebrows and the rest, and gives the eyes their colour. */
function takeApart(picture: ImageBitmap, face: Layout, color: Rgb | null) {
  const { width, height } = picture;
  const from = sheet(width, height).c;
  from.drawImage(picture, 0, 0);
  const all = from.getImageData(0, 0, width, height).data;
  const layers = { eyes: new ImageData(width, height), brows: new ImageData(width, height), rest: new ImageData(width, height) };
  for (let i = 0; i < all.length; i += 4) {
    const [x, y] = [(i / 4) % width, Math.floor(i / 4 / width)];
    let [r, g, b, a] = all.subarray(i, i + 4);
    // Blush and shadows on the skin were painted for one skin only.
    if (!a || (r > 150 && r - b > 34)) continue;
    if (color && y >= face.lid && a > 200 && r < 90) {
      for (const [cx, cy] of face.eyes) {
        if (inside(x, y, [cx, cy], face.iris) && !inside(x, y, [cx, cy + 1], face.pupil)) [r, g, b] = color.map((v) => v * (y < cy - face.iris[1] * 0.35 ? 0.62 : 1));
        const shine = face.pupil[0] * 0.62;
        if (inside(x, y, [cx + face.pupil[0], cy - face.pupil[1]], [shine, shine])) [r, g, b] = [255, 255, 255];
      }
    }
    const side = Math.min(x, width - x);
    const above = y < face.arch[1] + (side - face.arch[0]) * 0.2;
    if (above) layers.brows.data.set([r, g, b, a], i);
    if (y >= face.mouth) layers.rest.data.set([r, g, b, a], i);
    else if (!above || (face === LAYOUT.male && y >= face.lid)) layers.eyes.data.set([r, g, b, a], i);
  }
  const lay = (data: ImageData) => {
    const s = sheet(width, height);
    s.c.putImageData(data, 0, 0);
    return s.canvas;
  };
  return { eyes: lay(layers.eyes), brows: lay(layers.brows), rest: lay(layers.rest) };
}

/** The picture on a face: nose and mouth as they are, with the chosen eyes and eyebrows. */
export function drawFace(picture: ImageBitmap, look: Look): HTMLCanvasElement {
  const face = LAYOUT[look.gender];
  const { width, height } = picture;
  const { canvas, c } = sheet(width, height);
  const { eyes, brows, rest } = takeApart(picture, face, look.eyeColor ? [...EYE_COLORS[look.eyeColor][1]] : null);
  c.imageSmoothingQuality = 'high';
  c.drawImage(rest, 0, 0);
  const half = width / 2;
  face.eyes.forEach(([cx, cy], i) => {
    const left = i * half;
    const form = EYE_FORMS[look.eyes];
    c.save();
    c.beginPath();
    c.rect(left, 0, half, height);
    c.clip();
    if (form) {
      c.translate(cx, cy);
      c.transform(form.width, form.slant * (i ? 1 : -1), 0, form.height, 0, 0);
      c.translate(-cx, -cy);
      c.drawImage(eyes, 0, 0);
    } else {
      const drop = Math.round(11 * face.scale);
      const top = face.lid - 8;
      const lid = Math.round(cy - face.iris[1] * 0.62);
      c.save();
      c.beginPath();
      c.rect(left, lid + drop - LID, half, height);
      c.clip();
      c.drawImage(eyes, 0, 0);
      c.restore();
      c.drawImage(eyes, left, top, half, lid - top, left, top + drop, half, lid - top);
    }
    c.restore();
  });
  const line = BROW_LINES[look.brows];
  if (!line) c.drawImage(brows, 0, 0);
  else {
    c.fillStyle = BROW_COLOR;
    for (const mirrored of [false, true]) {
      c.beginPath();
      for (const [x, y] of line) {
        const at = face.brow + x * face.scale;
        c.lineTo(mirrored ? width - at : at, 14 + y * face.scale);
      }
      c.fill();
    }
  }
  return canvas;
}
