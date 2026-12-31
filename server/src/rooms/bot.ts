import { BROWS, CLASS_IDS, EYE_COLORS, EYE_SHAPES, GENDERS, HAIR_COLORS, HAIR_STYLES, OUTFITS, SKINS, type SeatRequest } from '@arena/shared';
import type { Purse } from '../money/purse.ts';

/** Bots for whoever waits alone. */
export interface BotOptions {
  purse: Purse;
  /** Milliseconds somebody waits alone until a bot is announced, and from then until it joins. */
  after: number;
  joins: number;
}

const NAMES = ['Alder', 'Bryn', 'Cedar', 'Dale', 'Ember', 'Fern', 'Hazel', 'Linden', 'Rowan', 'Sage', 'Wren', 'Yarrow'];

const place = (list: readonly unknown[]) => Math.floor(Math.random() * list.length);
const any = <T>(list: readonly T[]) => list[place(list)];

/** A character like anybody could make one, except that its name says what it is. */
export function newBot(): Omit<SeatRequest, 'wallet'> {
  const gender = any(GENDERS);
  const look = {
    gender, hair: place(HAIR_STYLES[gender]), hairColor: place(HAIR_COLORS), eyes: place(EYE_SHAPES), eyeColor: place(EYE_COLORS), brows: place(BROWS),
    skin: place(SKINS), outfit: place(OUTFITS),
  };
  return { cls: any(CLASS_IDS), name: `Bot ${any(NAMES)}`, look };
}
