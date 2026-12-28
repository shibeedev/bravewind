export const SLOTS = ['weapon', 'armor', 'charm'] as const;
export type Slot = (typeof SLOTS)[number];

export interface ItemDef {
  name: string;
  slot: Slot;
  text: string;
}

export const ITEMS = {
  forgedSteel: { name: 'Forged Steel', slot: 'weapon', text: 'Basic attacks deal 20% more damage.' },
  houndFang: { name: 'Hound Fang', slot: 'weapon', text: 'Basic attacks bleed for 15% more over 3 seconds.' },
  stormCore: {
    name: 'Storm Core',
    slot: 'weapon',
    text: 'After 4 hits, the next one jumps to 2 targets nearby for 50% each.',
  },
  leatherCoat: { name: 'Leather Coat', slot: 'armor', text: 'Take 12% less damage.' },
  thornMail: { name: 'Thorn Mail', slot: 'armor', text: 'Return 15% of the damage to attackers within 2 m.' },
  windCloak: { name: 'Wind Cloak', slot: 'armor', text: 'Run 12% faster.' },
  bloodCharm: { name: 'Blood Charm', slot: 'charm', text: '20% more full health.' },
  swiftCharm: { name: 'Swift Charm', slot: 'charm', text: 'Cooldowns are 15% shorter.' },
  vigorCharm: {
    name: 'Vigor Charm',
    slot: 'charm',
    text: 'After 5 seconds without a fight, heal 2% of your health every second.',
  },
} as const satisfies Record<string, ItemDef>;

export type ItemId = keyof typeof ITEMS;
export const ITEM_IDS = Object.keys(ITEMS) as ItemId[];
/** Worn items by slot, in the order of SLOTS. */
export type Worn = [ItemId | null, ItemId | null, ItemId | null];

export const ITEM_EFFECTS = {
  steelDamage: 0.2,
  bleedShare: 0.15,
  bleedSeconds: 3,
  stormHits: 4,
  stormTargets: 2,
  stormShare: 0.5,
  stormRange: 5,
  leatherCut: 0.12,
  thornShare: 0.15,
  thornRange: 2,
  cloakSpeed: 0.12,
  bloodHealth: 0.2,
  swiftCut: 0.15,
  vigorAfter: 5,
  vigorShare: 0.02,
} as const;
