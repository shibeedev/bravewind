import type { FighterHistory, PublicConfig, RoomHistory, RoomSummary, Seat, SeatRequest } from '@arena/shared';
import { recall, remember } from './store.ts';

export const SERVER_URL = (import.meta.env.VITE_SERVER_URL ?? `${location.protocol}//${location.hostname}:2567`).replace(/\/$/, '');

/** The match server did not answer at all. */
export class ServerAway extends Error {}

async function call<T>(path: string, body?: unknown, patience = 15_000): Promise<T> {
  let answer: Response;
  try {
    answer = await fetch(`${SERVER_URL}/api/${path}`, {
      signal: AbortSignal.timeout(patience),
      ...(body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}),
    });
  } catch {
    throw new ServerAway('The match server is not answering.');
  }
  const result = await answer.json();
  if (!answer.ok) throw new Error(result.error ?? 'Something went wrong.');
  return result;
}

/** Remembered, so money can still be taken back while the server is away. */
export async function loadConfig(): Promise<{ config: PublicConfig; away: boolean }> {
  try {
    const config = await call<PublicConfig>('config');
    remember('config', config);
    return { config, away: false };
  } catch (error) {
    const config = recall<PublicConfig>('config');
    if (!config) throw error;
    return { config, away: true };
  }
}

export const reserveSeat = (request: SeatRequest) => call<Seat>('seats', request);
/** Hands over a call the player has signed. The server pays the network fee. Returns the transaction. */
export const relay = async (func: string, auth: string[]) =>
  (await call<{ data: { hash: string } }>('relay', { func, auth }, 60_000)).data.hash;
export const loadRooms = () => call<RoomSummary[]>('rooms');
export const loadRoom = (room: string) => call<RoomHistory>(`rooms/${room}`);
/** What the chain has on record for one's own fighter, also while the room is running. */
export const loadFighter = (character: string) => call<FighterHistory>(`fighters/${character}`);
