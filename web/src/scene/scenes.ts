import { GATES, type ClassId, type Point } from '@arena/shared';
import type { Shot } from './stage.ts';
import { FIRE } from './world.ts';

/** One place of the village, seen from a fixed side, for the pages around a match. */
interface Scene {
  shot: Shot;
  /** Where the fighter of the player stands. */
  spot?: Point;
  /** Which way it faces, in degrees. */
  turn?: number | Record<ClassId, number>;
  /** Comes running from here. */
  from?: Point;
  /** Without the weapon, to show the clothes. */
  bare?: boolean;
  dead?: boolean;
  /** The open exit next to it. */
  gate?: Point;
  /** A purse on the ground. */
  purse?: Point;
}

const CAMP = { x: FIRE.x + 2.1, z: FIRE.z + 1.5 };
/** The exit at the southern edge. */
const GATE = GATES[2];

const SCENES = {
  gate: { shot: { at: [-12.3, 2.4, 42.5], pitch: 22, yaw: 14, far: 21, sharp: 0.5 }, gate: GATE },
  camp: { shot: { at: [CAMP.x, 0.86, CAMP.z], pitch: 17, yaw: 0, far: 8.6, sharp: 0.45 }, spot: CAMP, turn: { warrior: 6, archer: 40, mage: 0, assassin: 12 } },
  mirror: { shot: { at: [CAMP.x, 1.3, CAMP.z], pitch: 8, yaw: 0, far: 4.3, sharp: 0.9, blur: 3 }, spot: CAMP, turn: 28, bare: true },
  waiting: { shot: { at: [-1.9, 0.2, 1.2], pitch: 20, yaw: 10, far: 13, sharp: 0.45 }, spot: { x: 1, z: 1.4 }, turn: -60 },
  out: { shot: { at: [-11.3, 1.9, 42.2], pitch: 18, yaw: 12, far: 14.5, sharp: 0.5 }, from: { x: -9.2, z: 35 }, spot: { x: -9.2, z: 42.6 }, turn: 0, gate: GATE },
  dead: { shot: { at: [0.2, 0.6, 2.2], pitch: 30, yaw: -8, far: 11, sharp: 0.5 }, spot: { x: 2.4, z: 1.6 }, turn: 40, dead: true },
  dropped: { shot: { at: [0.2, 0.6, 2.2], pitch: 30, yaw: -8, far: 11, sharp: 0.5 }, spot: { x: 2.4, z: 1.2 }, turn: 40, dead: true, purse: { x: 3.2, z: 2.5 } },
  village: { shot: { at: [4, 1, 2], pitch: 38, yaw: 0, far: 42, sharp: 0.8 } },
} satisfies Record<string, Scene>;
export type SceneId = keyof typeof SCENES;
export const sceneOf = (id: SceneId): Scene => SCENES[id];
