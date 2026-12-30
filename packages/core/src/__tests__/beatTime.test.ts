import { describe, expect, it } from 'vitest';
import {
  BEAT_LIMIT,
  BEAT_UNITS_PER_QUARTER,
  beatOfUnits,
  beatProblem,
  beatUnits,
  tickOfBeatUnits,
} from '../beatTime';

/** mulberry32 */
function random(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('the beat grid', () => {
  it.each([24, 48, 96, 120, 192, 240, 384, 480, 960, 1920, 15360])(
    'holds every tick of %i ppqn',
    (ppqn) => {
      expect(BEAT_UNITS_PER_QUARTER % ppqn).toBe(0);
    }
  );

  it.each([3, 5, 6, 7, 9])('a beat divided by %i comes back as the same number', (parts) => {
    expect(BEAT_UNITS_PER_QUARTER % parts).toBe(0);
    expect(beatOfUnits(beatUnits(1 / parts))).toBe(1 / parts);
  });

  it('reads every place below the limit back as its unit, sums included', () => {
    const next = random(7);
    const limit = beatUnits(BEAT_LIMIT);
    for (let i = 0; i < 20_000; i++) {
      const start = Math.floor(next() * limit * 0.5);
      const length = Math.floor(next() * limit * 0.5);
      expect(beatUnits(beatOfUnits(start) + beatOfUnits(length))).toBe(start + length);
    }
  });

  it('gives places that touch one tick, where a sum of beats gives two', () => {
    const [start, length] = [311079130, 734582];
    expect(tickOfBeatUnits(start + length, 480)).toBe(464009);
    expect(Math.round((beatOfUnits(start) + beatOfUnits(length)) * 480)).toBe(464008);
  });

  it('takes 0 up to the limit and names what it refuses', () => {
    expect([0, 1 / 3, BEAT_LIMIT - 1].map(beatProblem)).toEqual([null, null, null]);
    for (const bad of [-1, NaN, Infinity, BEAT_LIMIT, '1', null, undefined]) {
      expect(beatProblem(bad)).toMatch(/a beat must be a number of 0 or more and less than 2\^32/);
    }
    expect(beatProblem('1')).toContain('the string "1"');
  });
});
