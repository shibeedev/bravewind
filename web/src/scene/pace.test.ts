import { expect, test } from 'vitest';
import { Pace } from './pace.ts';

/** Plays `seconds` of pictures. `speed` tells how long one takes, in milliseconds, at each step. */
function play(steps: number, speed: (step: number, now: number) => number, seconds = 60) {
  const pace = new Pace(steps);
  const seen = [0];
  for (let now = 1; now < seconds * 1000; now += speed(seen.at(-1)!, now)) {
    const step = pace.frame(now);
    if (step !== null) seen.push(step);
  }
  return seen;
}

test('a fast computer keeps the best picture', () => {
  expect(play(5, () => 16.7)).toEqual([0]);
});

test('a slow one goes down until it is fast enough', () => {
  expect(play(5, (step) => [60, 40, 16.7, 10, 10][step])).toEqual([0, 1, 2]);
  expect(play(5, (step) => [600, 400, 200, 130, 60][step], 120)).toEqual([0, 1, 2, 3, 4]);
});

test('one step that changes nothing is passed over', () => {
  expect(play(5, (step) => [40, 40, 16.7, 10, 10][step])).toEqual([0, 1, 2]);
});

test('a browser that holds the pictures back gets the best one again', () => {
  expect(play(5, () => 33.3)).toEqual([0, 1, 2, 0]);
  expect(play(2, () => 33.3)).toEqual([0, 1, 0]);
});

test('a hiccup or a hidden page changes nothing', () => {
  expect(play(5, (_, now) => (now % 5000 < 20 ? 400 : 16.7))).toEqual([0]);
  expect(play(5, (_, now) => (now % 9000 < 20 ? 5000 : 16.7))).toEqual([0]);
});

test('coming to a fuller place meanwhile does not hide that a step helps', () => {
  // The menu takes 40 ms at the best step. The match, from the third second on, takes twice as long.
  expect(play(2, (step, now) => (now < 3000 ? 40 : 80) * [1, 0.55][step])).toEqual([0, 1, 0, 1]);
});
