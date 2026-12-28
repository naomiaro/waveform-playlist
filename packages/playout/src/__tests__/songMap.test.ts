import { describe, expect, it } from 'vitest';
import { createSongMap } from '../songMap';

/** Two seconds or so of a glide from 60 to 180 bpm, and steady after it. */
const map = createSongMap(
  {
    tempos: [
      { beat: 0, bpm: 60 },
      { beat: 4, bpm: 180, interpolation: 'linear' },
    ],
    meters: [],
  },
  192
);
const top = map.secondsAt(192 * 4);
/** The ticks Tone counts in a step from `seconds` on. */
const ticksOf = (seconds: number, { bpm, until }: { bpm: number; until: number }) =>
  ((until - seconds) * bpm * 192) / 60;

describe('a step of a glide', () => {
  it.each([
    ['is 50 ms long', 1, Infinity, 1.05],
    ['ends at the limit', 1, 1.02, 1.02],
    ['ends where the glide does', top - 0.01, Infinity, top],
  ])('%s, and has the ticks of its stretch', (_, seconds, limit, until) => {
    const step = map.stepFrom(seconds, limit);
    expect(step.until).toBeCloseTo(until, 9);
    expect(ticksOf(seconds, step)).toBeCloseTo(map.tickAt(until) - map.tickAt(seconds), 6);
  });
});

it('is in the ticks Tone counts, whatever they are', () => {
  const tempos = [
    { beat: 0, bpm: 120 },
    { beat: 2, bpm: 60 },
  ];
  for (const tonePpq of [24, 192, 1000]) {
    const stepped = createSongMap({ tempos, meters: [] }, tonePpq);
    expect(stepped.stepFrom(0, Infinity)).toEqual({ bpm: 120, until: 1 });
    expect(stepped.stepFrom(2, Infinity)).toEqual({ bpm: 60, until: Infinity });
    expect(stepped.tickAt(2)).toBeCloseTo(3 * tonePpq, 9);
    expect(stepped.secondsAt(3 * tonePpq)).toBeCloseTo(2, 12);
  }
});

describe('a step of a Tone that is a few ticks off', () => {
  it('ends at the limit', () => {
    expect(map.stepFromTick(1, map.tickAt(1) + 1, 1.02).until).toBeCloseTo(1.02, 9);
  });

  it.each([
    ['ends at the next tempo', 3, top],
    ['goes past one that is a tick away', 1, top + 0.05],
  ])('%s', (_, ticks, until) => {
    // At 180 bpm a tick is 1.7 ms.
    const seconds = map.secondsAt(192 * 4 - ticks);
    const step = map.stepFromTick(seconds, 192 * 4 - ticks, Infinity);
    expect(Math.abs(step.until - until)).toBeLessThan(0.003);
  });
});

describe('catching up', () => {
  it.each([3, 20, -3, -20])(
    '%s ticks off: on the tick at its end, half to twice as fast',
    (off) => {
      const step = map.catchUp(1, map.tickAt(1) + off, Infinity)!;
      expect(map.tickAt(1) + off + ticksOf(1, step)).toBeCloseTo(map.tickAt(step.until), 6);
      const share = ticksOf(1, step) / (map.tickAt(step.until) - map.tickAt(1));
      expect(share).toBeGreaterThanOrEqual(0.5);
      expect(share).toBeLessThanOrEqual(2);
      expect(step.until - 1).toBeLessThanOrEqual(0.5 + 1e-9);
    }
  );

  it('is given up when it takes too long, or longer than up to the limit', () => {
    expect(map.catchUp(1, map.tickAt(1) + 400, Infinity)).toBeNull();
    expect(map.catchUp(1, map.tickAt(1) - 400, Infinity)).toBeNull();
    expect(map.catchUp(1, map.tickAt(1) - 20, 1.02)).toBeNull();
  });
});
