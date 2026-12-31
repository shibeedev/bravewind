import { EYE_COLORS, HAIR_COLORS, type Look } from '@arena/shared';
import { blend, shade, type Rgb } from './mesh.ts';

type Spot = [x: number, y: number];

/**
 * The picture is wrapped around the front of the head. One unit is half a millimetre there: the middle of
 * the face is 0, down is positive, and 0 is the height of the eyes.
 */
const SIZE = { left: -200, top: -139, width: 400, height: 330 };
const DOTS = 3;
const EYE: Spot = [105, 2];
const EYE_SIZE = 1.16;
const INK = '#1c100c';
const css = (c: Rgb) => `rgb(${c.map(Math.round).join()})`;

/** One eye, drawn from its middle, with the nose to the left. */
interface Eye {
  white: string;
  /** The heavy line of the upper lid. */
  lid: string;
  /** Finer lines: the lower lid and the fold above. */
  lines: string[];
  iris: { at: Spot; size: Spot };
}
/** In the order of the choices: sharp, half shut, rising outwards, big and round, falling outwards. */
const EYES: Eye[] = [
  {
    white: 'M-42,3 C-26,-9 4,-15 40,-12 C34,8 20,25 -4,26 C-24,26 -36,17 -42,3 Z',
    lid: 'M-49,6 C-34,-9 -8,-18 18,-19 C34,-20 46,-24 58,-30 C54,-19 48,-11 41,-6 C24,-13 -2,-12 -24,-5 C-34,-2 -42,3 -49,6 Z',
    lines: ['M-36,15 C-24,27 -6,31 8,29 C22,27 32,18 38,7 C30,16 20,22 6,24.500 C-8,26 -24,23 -36,15 Z'],
    iris: { at: [-3, 4], size: [18, 21] },
  },
  {
    white: 'M-42,6 C-26,-2 4,-6 41,-3 C34,12 20,25 -4,26 C-24,26 -36,17 -42,6 Z',
    lid: 'M-49,9 C-34,-3 -8,-11 18,-12 C34,-13 46,-16 58,-20 C54,-10 48,-2 41,2 C24,-4 -2,-3 -24,2 C-34,4 -42,7 -49,9 Z',
    lines: [
      'M-36,16 C-24,27 -6,31 8,29 C22,27 32,18 38,9 C30,17 20,22 6,24.500 C-8,26 -24,23 -36,16 Z',
      'M-34,-10 C-14,-20 14,-24 42,-23 C16,-20 -10,-16 -34,-10 Z',
    ],
    iris: { at: [-3, 7], size: [18, 20] },
  },
  {
    white: 'M-43,10 C-28,-5 2,-17 41,-23 C37,0 22,21 -4,25 C-24,27 -37,21 -43,10 Z',
    lid: 'M-50,14 C-36,-3 -10,-17 16,-24 C32,-28 46,-36 60,-47 C57,-33 51,-23 43,-16 C26,-18 0,-10 -23,1 C-34,6 -43,11 -50,14 Z',
    lines: ['M-37,20 C-24,30 -6,31 8,27 C23,22 34,9 40,-4 C31,8 20,17 6,21.500 C-8,26 -24,26 -37,20 Z'],
    iris: { at: [-3, 3], size: [18, 21] },
  },
  {
    white: 'M-40,4 C-28,-17 2,-25 36,-15 C36,10 22,33 -2,34 C-24,34 -36,21 -40,4 Z',
    lid: 'M-47,9 C-36,-15 -10,-30 14,-28 C30,-27 42,-24 55,-26 C51,-17 45,-11 38,-7 C24,-19 -2,-23 -22,-11 C-32,-5 -40,3 -47,9 Z',
    lines: ['M-33,22 C-22,35 -6,40 8,38 C22,35 32,23 36,10 C29,22 20,30 6,33 C-8,35 -22,31 -33,22 Z'],
    iris: { at: [-3, 5], size: [22, 26] },
  },
  {
    white: 'M-41,-4 C-26,-15 6,-16 40,-1 C33,13 20,25 -4,25 C-24,24 -36,13 -41,-4 Z',
    lid: 'M-48,-2 C-34,-17 -8,-23 16,-19 C34,-15 46,-7 57,4 C52,8 46,8 40,6 C26,-9 0,-15 -22,-11 C-32,-9 -40,-5 -48,-2 Z',
    lines: ['M-35,10 C-24,24 -6,30 8,28 C22,26 32,19 38,11 C30,18 20,21 6,23.500 C-8,25 -24,20 -35,10 Z'],
    iris: { at: [-3, 4], size: [18, 21] },
  },
];
/** Outlines of eyebrows, drawn from the middle of the eye like it. */
const BROWS = [
  'M-55,-26 C-50,-31 -47,-35 -46,-40 C-22,-47 6,-57 34,-62 C46,-60 57,-54 68,-46 C50,-49 36,-49 26,-47 C2,-41 -24,-31 -52,-19 Z',
  'M-50,-37 C-22,-43 12,-48 40,-49 C50,-47 58,-43 65,-38 C48,-40 34,-40 22,-39 C-2,-37 -26,-32 -49,-26 Z',
  'M-50,-34 C-26,-48 6,-57 34,-55 C48,-52 58,-45 65,-37 C50,-45 36,-49 20,-49 C-4,-48 -28,-41 -50,-34 Z',
];
const NOSE = 'M-9,96 C-7,103 -3,107 4,107 C-1,111 -10,108 -12,99 Z M9,104 C13,103 16,101 18,98 C18,103 14,107 9,107 Z';
const NOSE_SHADE = 'M-7,108 C2,113 16,111 22,100 C18,117 0,120 -7,108 Z';
const MOUTH = 'M-56,152 C-38,145 -14,148 0,149 C16,150 36,146 56,153 C38,153.500 18,156.500 0,156.500 C-16,156 -38,152 -56,152 Z';
const SMALL_MOUTH = 'M-27,153 C-18,150.500 -7,152.500 0,153.500 C7,152.500 18,150.500 27,153 C18,155.500 8,158.500 0,158.500 C-8,158.500 -18,155.500 -27,153 Z';
/** Lashes of a woman, at the outer end of the upper lid. */
const LASHES = ['M36,-22 C48,-28 58,-36 64,-46 C64,-34 57,-23 46,-14 Z', 'M42,-14 C54,-17 64,-22 72,-30 C70,-19 62,-10 48,-6 Z'];
/** How much higher or lower they sit on each eye. */
const LASHES_AT: Spot[] = [[0, 0], [0, 9], [2, -15], [-3, 2], [0, 24]];
const MOUTH_SHADE = 'M-20,168 C-8,171 8,171 20,168 C12,177 -12,177 -20,168 Z';

/** The lines of a face: ink on see-through ground, with soft patches where the skin is in its own shadow. */
export function drawFace(look: Look): HTMLCanvasElement {
  const canvas = Object.assign(document.createElement('canvas'), { width: SIZE.width * DOTS, height: SIZE.height * DOTS });
  const c = canvas.getContext('2d')!;
  c.scale(DOTS, DOTS);
  c.translate(-SIZE.left, -SIZE.top);
  const paint = (shape: string, color: string) => {
    c.fillStyle = color;
    c.fill(new Path2D(shape));
  };
  const dark = 'rgba(92, 34, 14, 0.34)';
  const woman = look.gender === 'female';
  for (const shape of woman ? [NOSE_SHADE] : [NOSE_SHADE, MOUTH_SHADE]) paint(shape, dark);
  if (woman) paint(SMALL_MOUTH, 'rgba(150, 44, 40, 0.9)');
  for (const shape of woman ? [] : [NOSE, MOUTH]) paint(shape, INK);
  const eye = EYES[look.eyes];
  const color: Rgb = [...EYE_COLORS[look.eyeColor][1]];
  const hair: Rgb = [...HAIR_COLORS[look.hairColor][1]];
  for (const side of [1, -1]) {
    c.save();
    c.translate(EYE[0] * side, EYE[1]);
    const size = woman ? 1.3 : EYE_SIZE;
    c.scale(side * size, size);
    c.save();
    if (woman) {
      c.translate(4, -16);
      c.scale(0.8, 0.62);
    }
    paint(BROWS[look.brows], css(blend(hair, [20, 11, 8], 0.72)));
    c.restore();
    c.save();
    c.clip(new Path2D(eye.white));
    c.fillStyle = '#fbfaf6';
    c.fillRect(-80, -80, 160, 160);
    // The light comes from the same side for both eyes.
    c.scale(side, 1);
    iris(c, [eye.iris.at[0] * side, eye.iris.at[1]], eye.iris.size, color);
    c.scale(side, 1);
    // The lid throws a shadow on the eye.
    c.translate(0, 11);
    c.fillStyle = 'rgba(38, 52, 84, 0.36)';
    c.fill(new Path2D(eye.lid));
    c.translate(0, -5);
    c.fill(new Path2D(eye.lid));
    c.restore();
    for (const shape of [eye.lid, ...eye.lines]) paint(shape, INK);
    if (woman) {
      const [dx, dy] = LASHES_AT[look.eyes];
      c.translate(dx, dy);
      for (const shape of LASHES) paint(shape, INK);
    }
    c.restore();
  }
  return canvas;
}

function iris(c: CanvasRenderingContext2D, [x, y]: Spot, [rx, ry]: Spot, color: Rgb) {
  const oval = (dx: number, dy: number, w: number, h: number, fill: string) => {
    c.fillStyle = fill;
    c.beginPath();
    c.ellipse(x + dx, y + dy, w, h, 0, 0, Math.PI * 2);
    c.fill();
  };
  oval(0, 0, rx + 2, ry + 2, INK);
  oval(0, 0, rx, ry, css(shade(color, 0.5)));
  c.save();
  c.beginPath();
  c.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
  c.clip();
  oval(0, ry * 0.75, rx * 1.05, ry * 0.95, css(color));
  oval(0, ry * 1.05, rx * 0.8, ry * 0.62, css(blend(color, [255, 255, 255], 0.38)));
  c.restore();
  oval(0, -1, rx * 0.52, ry * 0.56, INK);
  oval(-rx * 0.4, -ry * 0.38, rx * 0.3, ry * 0.3, '#fff');
  oval(rx * 0.42, ry * 0.42, rx * 0.14, ry * 0.14, '#fff');
}
