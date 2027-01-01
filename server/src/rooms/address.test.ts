import { afterAll, beforeAll, expect, it } from 'vitest';
import { openHouse } from './testkit.ts';

let house: Awaited<ReturnType<typeof openHouse>>;
beforeAll(async () => {
  house = await openHouse(undefined, { perMinute: 2 });
});
afterAll(() => house.game.stop());

it('counts players behind a proxy by their own address', async () => {
  const ask = async (from: string) => (await fetch(`${house.url}/api/seats`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': from }, body: '{}',
  })).status;
  expect([await ask('203.0.113.1'), await ask('203.0.113.1'), await ask('203.0.113.1')]).toEqual([400, 400, 429]);
  expect(await ask('203.0.113.2')).toBe(400);
  expect(await ask('198.51.100.7, 203.0.113.1')).toBe(429);
});
