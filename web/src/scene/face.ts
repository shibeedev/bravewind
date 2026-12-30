import { EYE_COLORS, type Gender, type Look } from '@arena/shared';
import { shade, type Rgb } from './mesh.ts';

type Spot = [x: number, y: number];

/** Where things are on a face picture. The right half mirrors the left. */
interface Layout {
  eyes: [Spot, Spot];
  iris: Spot;
  pupil: Spot;
  /** Nose and mouth lie below this row. */
  mouth: number;
  /** Eyebrows of the picture: above this line, which falls towards the temples. */
  arch: Spot;
  /** Where drawn eyebrows begin, and how big the whole picture is drawn. */
  brow: number;
  scale: number;
}
const LAYOUT: Record<Gender, Layout> = {
  male: { eyes: [[79, 77], [215, 77]], iris: [12, 15], pupil: [5, 7], mouth: 108, arch: [20, 41], brow: 22, scale: 1 },
  female: { eyes: [[104, 104], [274, 104]], iris: [16, 18], pupil: [7, 9], mouth: 140, arch: [30, 41], brow: 30, scale: 1.24 },
};
/** Outlines of eyebrows that are not on the picture, from the nose outwards. */
const BROW_LINES: (Spot[] | null)[] = [
  null,
  [[0, 10], [5, 2], [96, 6], [103, 16], [93, 23], [4, 19]],
  [[0, 18], [38, 3], [70, 3], [102, 17], [99, 21], [68, 10], [40, 10], [4, 21]],
];
/** Eyebrows, lashes and pupils. */
const INK = '#24150e';
/** One eye, drawn from its middle with the nose to the right. */
interface Eye {
  white: string;
  /** Everything in the colour of the lashes, over the iris. */
  lashes: string;
  /** How far the iris sits below the middle, and how much bigger it is. */
  drop?: number;
  grow?: number;
  /** Where a lowered lid ends. Others end where the iris begins. */
  lid?: number;
}
/** In the order of the choices: level, half shut, rising outwards, big and round, falling outwards. */
const EYES: Record<Gender, Eye[]> = {
  male: [
    {
      white: 'M-38,-3 C-28,-13 -14,-14 2,-13 C18,-12 30,-4 38,9 C28,16 14,20 0,20 C-16,19 -29,11 -38,-3 Z',
      lashes: 'M-52,-10 C-38,-18 -20,-21 0,-20 C20,-18 34,-8 41,11 C31,-2 18,-11 2,-12 C-14,-13 -27,-10 -36,1 C-41,-4 -46,-8 -52,-10 Z M-24,14 C-10,20 12,21 26,15 C14,25 -12,25 -24,14 Z',
    },
    {
      white: 'M-38,1 C-26,-5 -12,-5 2,-4 C16,-3 28,2 37,10 C28,16 14,20 0,20 C-16,19 -29,12 -38,1 Z',
      lashes: 'M-52,-4 C-38,-11 -20,-13 0,-12 C18,-11 32,-4 41,11 C31,2 18,-2 2,-3 C-14,-4 -26,-3 -36,4 C-41,1 -46,-2 -52,-4 Z M-24,14 C-10,20 12,21 26,15 C14,25 -12,25 -24,14 Z M-36,-15 C-18,-21 8,-21 28,-11 C8,-18 -16,-18 -36,-15 Z',
      drop: 2, lid: -4,
    },
    {
      white: 'M-39,-12 C-28,-18 -14,-17 2,-13 C18,-9 30,0 38,14 C28,19 14,21 0,20 C-16,17 -30,4 -39,-12 Z',
      lashes: 'M-54,-25 C-40,-27 -20,-26 0,-20 C20,-15 34,-4 41,17 C31,3 18,-7 2,-12 C-14,-16 -27,-16 -37,-8 C-42,-15 -48,-21 -54,-25 Z M-26,8 C-12,19 10,22 26,18 C12,27 -14,24 -26,8 Z',
    },
    {
      white: 'M-37,4 C-30,-12 -14,-15 1,-14 C17,-13 30,-3 37,12 C29,24 15,29 0,29 C-17,28 -30,19 -37,4 Z',
      lashes: 'M-50,-4 C-39,-17 -20,-21 0,-20 C20,-18 34,-6 40,14 C30,0 17,-11 1,-12 C-15,-13 -28,-7 -35,8 C-39,3 -44,-1 -50,-4 Z M-24,22 C-10,29 12,30 25,24 C13,34 -12,34 -24,22 Z',
      drop: 6, grow: 1.15,
    },
    {
      white: 'M-39,11 C-30,-3 -16,-10 0,-11 C14,-11 28,-8 37,1 C30,14 16,21 0,22 C-16,22 -30,19 -39,11 Z',
      lashes: 'M-54,13 C-42,-4 -20,-17 0,-18 C16,-19 32,-12 41,2 C29,-7 16,-10 1,-10 C-14,-9 -28,-2 -36,13 C-42,14 -48,14 -54,13 Z M-27,18 C-12,23 12,22 26,13 C14,27 -12,28 -27,18 Z',
      drop: 3,
    },
  ],
  female: [
    {
      white: 'M-48,1 C-36,-16 -18,-19 2,-18 C22,-16 37,-5 48,14 C36,22 18,25 0,25 C-20,24 -36,16 -48,1 Z',
      lashes: 'M-71,-27 C-58,-25 -48,-26 -36,-29 C-22,-33 -8,-33 6,-31 C30,-27 45,-10 52,16 C41,-2 24,-15 2,-16 C-20,-17 -34,-12 -46,6 C-52,-7 -60,-18 -71,-27 Z M-30,18 C-12,26 14,27 32,20 C16,32 -14,31 -30,18 Z',
    },
    {
      white: 'M-48,5 C-34,-5 -16,-7 2,-6 C22,-4 37,4 48,16 C36,23 18,25 0,25 C-20,24 -36,17 -48,5 Z',
      lashes: 'M-71,-15 C-58,-14 -48,-15 -36,-17 C-22,-20 -8,-20 6,-18 C30,-14 45,-2 52,18 C41,5 24,-3 2,-4 C-20,-5 -34,-2 -46,10 C-52,0 -60,-8 -71,-15 Z M-30,18 C-12,26 14,27 32,20 C16,32 -14,31 -30,18 Z M-44,-26 C-22,-33 12,-32 36,-17 C12,-28 -20,-29 -44,-26 Z',
      drop: 3, lid: -6,
    },
    {
      white: 'M-49,-12 C-36,-23 -18,-22 2,-17 C22,-11 37,1 48,19 C36,25 18,27 0,25 C-20,22 -37,8 -49,-12 Z',
      lashes: 'M-73,-42 C-60,-38 -48,-36 -36,-37 C-22,-38 -8,-35 6,-30 C30,-22 45,-4 52,21 C41,4 24,-9 2,-15 C-20,-20 -35,-20 -47,-7 C-53,-21 -62,-33 -73,-42 Z M-31,12 C-13,25 13,28 32,24 C15,35 -15,30 -31,12 Z',
      drop: 2,
    },
    {
      white: 'M-47,2 C-37,-20 -18,-25 2,-24 C21,-22 37,-8 47,13 C37,24 19,29 0,29 C-20,28 -37,20 -47,2 Z',
      lashes: 'M-68,-25 C-57,-26 -48,-29 -37,-35 C-23,-41 -8,-42 6,-39 C30,-34 45,-13 51,15 C40,-6 23,-21 2,-22 C-20,-23 -35,-14 -45,8 C-50,-6 -58,-17 -68,-25 Z M-30,22 C-12,30 14,31 32,24 C16,36 -14,35 -30,22 Z',
      drop: 2, grow: 1.2,
    },
    {
      white: 'M-49,12 C-38,-8 -20,-16 0,-17 C20,-17 37,-10 48,2 C38,18 20,26 0,26 C-20,26 -38,22 -49,12 Z',
      lashes: 'M-63,7 C-56,-4 -49,-16 -38,-23 C-22,-31 -6,-32 8,-31 C28,-29 44,-16 52,3 C38,-9 22,-15 2,-15 C-18,-14 -34,-6 -46,16 C-51,12 -57,9 -63,7 Z M-33,20 C-13,28 14,26 32,16 C16,31 -15,33 -33,20 Z',
      drop: 3,
    },
  ],
};

const sheet = (width: number, height: number) => {
  const canvas = Object.assign(document.createElement('canvas'), { width, height });
  return { canvas, c: canvas.getContext('2d', { willReadFrequently: true })! };
};

/** Takes the eyebrows and the rest out of the picture. Its eyes are not used. */
function takeApart(picture: ImageBitmap, face: Layout) {
  const { width, height } = picture;
  const from = sheet(width, height).c;
  from.drawImage(picture, 0, 0);
  const all = from.getImageData(0, 0, width, height).data;
  const layers = { brows: new ImageData(width, height), rest: new ImageData(width, height) };
  for (let i = 0; i < all.length; i += 4) {
    const [x, y] = [(i / 4) % width, Math.floor(i / 4 / width)];
    const [r, g, b, a] = all.subarray(i, i + 4);
    // Blush and shadows on the skin were painted for one skin only.
    if (!a || (r > 150 && r - b > 34)) continue;
    const side = Math.min(x, width - x);
    if (y < face.arch[1] + (side - face.arch[0]) * 0.2) layers.brows.data.set([r, g, b, a], i);
    if (y >= face.mouth) layers.rest.data.set([r, g, b, a], i);
  }
  const lay = (data: ImageData) => {
    const s = sheet(width, height);
    s.c.putImageData(data, 0, 0);
    return s.canvas;
  };
  return { brows: lay(layers.brows), rest: lay(layers.rest) };
}

function oval(c: CanvasRenderingContext2D, [x, y]: Spot, [rx, ry]: Spot, color: string) {
  c.fillStyle = color;
  c.beginPath();
  c.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
  c.fill();
}

/** Both eyes: the irises are darker below the lid, with outline, pupil and shine. */
function drawEyes(c: CanvasRenderingContext2D, { eyes, iris, pupil }: Layout, eye: Eye, color: Rgb) {
  const { drop = 0, grow = 1 } = eye;
  const [rx, ry, px, py] = [...iris, ...pupil].map((v) => v * grow);
  const lid = eye.lid ?? drop - ry;
  const both = (shape: string) => {
    const path = new Path2D();
    eyes.forEach(([x, y], i) => path.addPath(new Path2D(shape), new DOMMatrix([i ? -1 : 1, 0, 0, 1, x, y])));
    return path;
  };
  const white = both(eye.white);
  c.fillStyle = '#fff';
  c.fill(white);
  c.save();
  c.clip(white);
  for (const [x, y] of eyes) {
    const middle: Spot = [x, y + drop];
    oval(c, middle, [rx + 4, ry + 5], INK);
    oval(c, middle, [rx, ry], `rgb(${color.join()})`);
    c.save();
    c.beginPath();
    c.rect(x - rx, y + lid, rx * 2, ry * 0.65);
    c.clip();
    oval(c, middle, [rx, ry], `rgb(${shade(color, 0.62).join()})`);
    c.restore();
    oval(c, [x, y + drop + 1], [px, py], INK);
    oval(c, [x + px, y + lid + ry - py], [px * 0.62, px * 0.62], '#fff');
  }
  c.restore();
  c.fillStyle = INK;
  c.fill(both(eye.lashes));
}

/** The picture on a face: nose and mouth as they are, with the chosen eyes and eyebrows. */
export function drawFace(picture: ImageBitmap, look: Look): HTMLCanvasElement {
  const face = LAYOUT[look.gender];
  const { width, height } = picture;
  const { canvas, c } = sheet(width, height);
  const { brows, rest } = takeApart(picture, face);
  c.drawImage(rest, 0, 0);
  drawEyes(c, face, EYES[look.gender][look.eyes], [...EYE_COLORS[look.eyeColor][1]]);
  const line = BROW_LINES[look.brows];
  if (!line) c.drawImage(brows, 0, 0);
  else {
    c.fillStyle = INK;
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
