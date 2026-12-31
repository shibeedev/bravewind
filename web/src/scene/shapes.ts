import { hash } from '@arena/shared';
import { Voxels, hex, shade } from './mesh.ts';

const steel = (x: number, y: number, z: number) => shade(hex('#aeb9c6'), 0.86 + hash(x, y, z) * 0.24);
const wood = (x: number, y: number, z: number) => shade(hex('#6b4226'), 0.84 + hash(x, y >> 1, z) * 0.3);
const gold = hex('#d9a441');
const edge = hex('#f2f7ff');

/** A short, curved blade with a ring for the finger. Two of them are carried. */
export const dagger = () =>
  new Voxels(7, 19, 3).fill(0, 0, 0, 7, 19, 3, (x, y, z) => {
    if (y < 5) return x > 1 && x < 5 && z === 1 ? (y === 0 ? gold : y % 2 ? hex('#3a2130') : hex('#54304a')) : undefined;
    if (y === 5) return z === 1 || (x > 1 && x < 5) ? gold : undefined;
    const bend = Math.round(((y - 6) / 12) ** 2 * 2);
    const wide = y < 13 ? 2 : y < 17 ? 1 : 0;
    const off = x - 2 - bend;
    if (z !== 1 || off < 0 || off > wide) return undefined;
    return off === wide ? edge : shade(hex('#8d7fa6'), 0.9 + hash(x, y, z) * 0.25);
  });

/** Longer than its owner's arm and as wide as a hand. */
export const greatsword = () =>
  new Voxels(13, 46, 5).fill(0, 0, 0, 13, 46, 5, (x, y, z) => {
    const across = Math.abs(x - 6);
    if (y < 10) {
      if (y < 2) return across < 2 && Math.abs(z - 2) < 2 ? gold : undefined;
      return across < 1 + (y % 3 === 0 ? 1 : 0) && Math.abs(z - 2) < 2 ? (y % 3 === 0 ? hex('#c8a45a') : hex('#5a2a1c')) : undefined;
    }
    if (y < 13) return across < 7 - (y - 10) && Math.abs(z - 2) < 2 ? (y === 11 ? gold : shade(gold, 0.72)) : undefined;
    const half = y < 40 ? 4 : 4 - (y - 39) * 0.75;
    if (across > half || Math.abs(z - 2) > (across < 2 ? 1 : 0)) return undefined;
    if (across > half - 1) return edge;
    return across < 1 && y < 36 ? hex('#7d3a2c') : steel(x, y, z);
  });

/** A block of iron bound in gold on a long shaft. */
export const warhammer = () =>
  new Voxels(21, 40, 13).fill(0, 0, 0, 21, 40, 13, (x, y, z) => {
    const [across, deep] = [Math.abs(x - 10), Math.abs(z - 6)];
    if (y < 28) return across < 2 && deep < 2 && across + deep < 3 ? (y < 2 ? gold : y > 4 && y < 14 && y % 2 ? hex('#3a2214') : wood(x, y, z)) : undefined;
    if (y === 39) return across < 3 && deep < 3 ? gold : undefined;
    if (deep > 5 || (deep === 5 && (y === 28 || y === 38))) return undefined;
    if (across > 8) return y > 29 && y < 37 && deep < 5 ? shade(steel(x, y, z), 1.1) : undefined;
    if (across === 7 || across === 8) return gold;
    return across < 2 ? shade(gold, 0.8) : shade(steel(x, y, z), 0.7);
  });

/** Body of the falcon, its beak ahead. The wings are parts of their own, so they can beat. */
export const falconBody = () =>
  new Voxels(5, 6, 15).fill(0, 0, 0, 5, 6, 15, (x, y, z) => {
    const across = Math.abs(x - 2);
    if (z > 12) return across < 1 && y === 3 ? hex('#f0b429') : undefined;
    if (z > 9) return across < 2 && y > 1 ? (y === 4 && z === 11 && across === 1 ? hex('#1a1512') : y < 3 ? hex('#f4ead2') : hex('#5d4630')) : undefined;
    if (z < 4) return across < 2 + (z < 2 ? 1 : 0) && y === 3 ? shade(hex('#4a3626'), z % 2 ? 1 : 1.35) : undefined;
    if (across > 2 - (y === 0 || y === 5 ? 1 : 0)) return undefined;
    return y < 3 ? ((x + z) % 2 ? hex('#f4ead2') : hex('#c9b48c')) : shade(hex('#6d5238'), 0.85 + hash(x, y, z) * 0.3);
  });
/** One wing, reaching to the right from the body. */
export const falconWing = () =>
  new Voxels(15, 1, 8).fill(0, 0, 0, 15, 1, 8, (x, _, z) => {
    const back = Math.round((x / 14) ** 2 * 3);
    const long = x < 10 ? 5 : 5 - (x - 9) * 0.7;
    if (z > 7 - back || z < 7 - back - long) return undefined;
    return z === 7 - back ? hex('#8a6a48') : x > 11 || (x + z) % 4 === 0 ? hex('#3b2b1e') : shade(hex('#6d5238'), 0.85 + hash(x, 0, z) * 0.35);
  });

/** A round rock with moss on one side. */
export const boulder = () =>
  new Voxels(17, 17, 17).fill(0, 0, 0, 17, 17, 17, (x, y, z) => {
    const r = Math.hypot(x - 8, y - 8, z - 8) + hash(x >> 1, y >> 1, z >> 1) * 1.3;
    if (r > 8.6) return undefined;
    const tone = 0.72 + hash(x >> 1, y >> 1, z >> 1) * 0.42;
    return x + y > 21 ? shade(hex('#7f9446'), tone) : shade(hex('#a59b86'), tone);
  });

/** Iron jaws, open and flat on the ground. */
export const trap = () =>
  new Voxels(19, 4, 19).fill(0, 0, 0, 19, 4, 19, (x, y, z) => {
    const r = Math.hypot(x - 9, z - 9);
    if (y === 0) return r < 9.4 && r > 7 ? hex('#4d5058') : r < 3.4 ? hex('#a5432c') : Math.abs(x - 9) < 1 && r < 8 ? hex('#3d4047') : undefined;
    const tooth = r < 9 && r > 7.4 && (x + z) % 3 === 0;
    return tooth ? shade(hex('#cfd6de'), 0.7 + y * 0.12) : y === 1 && r < 2 ? hex('#c65a3a') : undefined;
  });
