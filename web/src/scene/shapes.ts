import { hash } from '@arena/shared';
import { Voxels, hex, shade } from './mesh.ts';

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
