import { expect, it } from 'vitest';
import { tierOf, type Tier } from '../src/orchestrator/viewport-tiers';

const bounds = { visibleStartPx: 100, visibleEndPx: 400, bufferStartPx: 50, bufferEndPx: 700 };

it.each<[string, number, number, Tier]>([
  ['inside what is visible', 150, 200, 'viewport'],
  ['around all of it', 0, 1000, 'viewport'],
  ['partly visible, partly in the buffer', 350, 100, 'viewport'],
  ['from where the visible part ends', 400, 100, 'buffer'],
  ['up to where it begins', 60, 40, 'buffer'],
  ['partly in the buffer, partly beyond', 650, 100, 'buffer'],
  ['from where the buffer ends', 700, 100, 'remaining'],
  ['up to where that begins', 0, 50, 'remaining'],
  ['far off', 5000, 100, 'remaining'],
])('a canvas %s', (_, globalPixelOffset, widthPx, tier) => {
  expect(tierOf({ globalPixelOffset, widthPx }, bounds)).toBe(tier);
});
