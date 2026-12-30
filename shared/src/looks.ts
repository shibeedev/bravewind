/** How a fighter looks. Nothing in here changes how it plays. */
export const GENDERS = ['male', 'female'] as const;
export type Gender = (typeof GENDERS)[number];

type Swatch = readonly [name: string, color: readonly [number, number, number]];

/** Everything one can choose from. A look holds places in these lists, so their order must stay. */
export const HAIR_STYLES: Record<Gender, readonly string[]> = { male: ['Short', 'Undercut', 'Quiff', 'Mohican'], female: ['Bun', 'Bob', 'Long'] };
export const HAIR_COLORS: readonly Swatch[] = [
  ['Brown', [92, 62, 44]], ['Black', [30, 26, 28]], ['Blond', [200, 156, 82]], ['Red', [106, 40, 22]], ['Silver', [168, 170, 176]],
];
export const EYE_SHAPES = ['Eyes 1', 'Eyes 2', 'Eyes 3', 'Eyes 4', 'Eyes 5'] as const;
export const EYE_COLORS: readonly Swatch[] = [['Dark', [44, 28, 20]], ['Blue', [70, 140, 226]], ['Green', [72, 166, 88]], ['Amber', [214, 138, 40]]];
export const BROWS = ['Bold', 'Straight', 'Thin'] as const;
export const SKINS: readonly Swatch[] = [
  ['Fair', [250, 197, 158]], ['Honey', [224, 164, 116]], ['Tan', [190, 126, 84]], ['Brown', [146, 92, 60]], ['Deep', [104, 64, 44]],
];
export const OUTFITS = ['Robe', 'Hoodie and jeans', 'Jacket and slacks', 'T-shirt and shorts'] as const;

export interface Look {
  gender: Gender;
  hair: number;
  hairColor: number;
  eyes: number;
  eyeColor: number;
  brows: number;
  skin: number;
  outfit: number;
}
export const PLAIN_LOOK: Look = { gender: 'male', hair: 0, hairColor: 0, eyes: 0, eyeColor: 0, brows: 0, skin: 0, outfit: 0 };

/** Turns whatever arrived into a look, or into nothing if any part of it does not exist. */
export function readLook(v: unknown): Look | null {
  const { gender, hair, hairColor, eyes, eyeColor, brows, skin, outfit } = (v ?? {}) as Look;
  if (!GENDERS.includes(gender)) return null;
  const chosen: [number, readonly unknown[]][] = [
    [hair, HAIR_STYLES[gender]], [hairColor, HAIR_COLORS], [eyes, EYE_SHAPES], [eyeColor, EYE_COLORS], [brows, BROWS], [skin, SKINS], [outfit, OUTFITS],
  ];
  if (!chosen.every(([i, list]) => Number.isInteger(i) && i >= 0 && i < list.length)) return null;
  return { gender, hair, hairColor, eyes, eyeColor, brows, skin, outfit };
}

export const NAME_LENGTH = 16;
/** A name without line breaks, invisible characters and needless spaces. Empty if nothing is left. */
export function cleanName(v: unknown): string {
  if (typeof v !== 'string') return '';
  const plain = v.normalize('NFC').replace(/\s+/gu, ' ').replace(/\p{C}/gu, '');
  return [...plain.trim()].slice(0, NAME_LENGTH).join('').trim();
}
