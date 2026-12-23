import { expect, it } from 'vitest';
import { needsResume } from '../needsResume';

it.each([
  ['running', false],
  ['suspended', true],
  ['interrupted', true],
  ['closed', false],
])('a %s audio context: %s', (state, needs) => {
  expect(needsResume({ state })).toBe(needs);
});
