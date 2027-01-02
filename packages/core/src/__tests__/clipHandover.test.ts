import { describe, expect, it } from 'vitest';
import {
  clipHandoverTime,
  clipJoinTime,
  isSameClipSound,
  playsToHandover,
  type ClipSound,
  type StartedSource,
} from '../clipHandover';

const audioBuffer = {} as AudioBuffer;
const clip: ClipSound = { audioBuffer, start: 1, offset: 0.5, duration: 3, gain: 1 };

describe('isSameClipSound', () => {
  it('a clip in another object, its times a rounding error apart', () => {
    const sum = 0.1 + 0.2;
    expect(isSameClipSound({ ...clip, start: 0.3 }, { ...clip, start: sum })).toBe(true);
    expect(isSameClipSound({ ...clip, offset: 0.3 }, { ...clip, offset: sum })).toBe(true);
    expect(isSameClipSound({ ...clip, duration: 0.3 }, { ...clip, duration: sum })).toBe(true);
  });

  it.each<[string, Partial<ClipSound>]>([
    ['buffer', { audioBuffer: {} as AudioBuffer }],
    ['start, with the same end', { start: 1.5, duration: 2.5 }],
    ['offset', { offset: 0.6 }],
    ['duration', { duration: 2 }],
    ['gain', { gain: 0.9 }],
    ['fade-in', { fadeIn: { duration: 1 } }],
    ['fade-out', { fadeOut: { duration: 1 } }],
  ])('another %s is another sound', (_, change) => {
    expect(isSameClipSound(clip, { ...clip, ...change })).toBe(false);
  });

  it('fades: the default type is a type, and one without a length is none', () => {
    const fadeIn = (duration: number, type?: 'logarithmic' | 'linear') => ({
      ...clip,
      fadeIn: { duration, type },
    });
    expect(isSameClipSound(fadeIn(1), fadeIn(1, 'logarithmic'))).toBe(true);
    expect(isSameClipSound(fadeIn(1), fadeIn(1, 'linear'))).toBe(false);
    expect(isSameClipSound(clip, fadeIn(0, 'linear'))).toBe(true);
  });
});

describe('clipHandoverTime', () => {
  it.each([44100, 48000])('is a little ahead, on a whole sample at %i Hz', (sampleRate) => {
    for (const currentTime of [0, 1.2345, 987.654]) {
      const time = clipHandoverTime({ currentTime, sampleRate, baseLatency: 0.005 });
      expect(time - currentTime).toBeGreaterThanOrEqual(0.025 - 1e-9);
      expect(time - currentTime).toBeLessThan(0.026);
      expect(time * sampleRate).toBeCloseTo(Math.round(time * sampleRate), 5);
    }
  });

  it('is further ahead on a context with large buffers', () => {
    const at = (baseLatency?: number) =>
      clipHandoverTime({ currentTime: 0, sampleRate: 48000, baseLatency });
    expect(at(0.1)).toBeCloseTo(0.12, 4);
  });

  it.each([0, NaN, undefined])('counts 15 ms for a context that reports %s', (baseLatency) => {
    const context = { currentTime: 10, sampleRate: 48000, baseLatency };
    const first = clipHandoverTime(context);
    expect(first).toBeCloseTo(10.035, 4);
    // An edit that follows needs as much of it still ahead.
    context.currentTime += 0.0099;
    expect(clipHandoverTime(context)).toBe(first);
    context.currentTime += 0.0002;
    expect(clipHandoverTime(context)).toBeCloseTo(10.0451, 4);
  });

  it('is one time for the edits that follow each other closely on one context', () => {
    const context = { currentTime: 10, sampleRate: 48000, baseLatency: 0.05 };
    const first = clipHandoverTime(context);
    context.currentTime += 0.0099;
    expect(clipHandoverTime(context)).toBe(first);
    expect(clipHandoverTime({ ...context })).toBeGreaterThan(first);
    // Too near for a source to be started for it.
    context.currentTime += 0.0002;
    const second = clipHandoverTime(context);
    expect(second - context.currentTime).toBeCloseTo(0.07, 4);
    // The clock went back.
    context.currentTime = 9.9;
    expect(clipHandoverTime(context)).toBeCloseTo(9.97, 4);
  });
});

const source = (startsAt: number, stopsAt = Infinity, elapsed = 1): StartedSource => ({
  startsAt,
  stopsAt,
  elapsed,
});

describe('playsToHandover', () => {
  const plays = (list: StartedSource[], now = 10) => list.map((s) => playsToHandover(s, list, now));

  it('a source that has begun does, one that has not does not', () => {
    expect(plays([source(9), source(10, Infinity, 0), source(10.001)])).toEqual([
      true,
      true,
      false,
    ]);
  });

  it('one that begins mid-clip within a few samples does, as a new clip joins it then', () => {
    expect(plays([source(10.00005)])).toEqual([true]);
    expect(plays([source(10.00005, Infinity, 0)])).toEqual([false]);
    expect(plays([source(10.0002)])).toEqual([false]);
  });

  it('one that carries on a sound does, through several passes', () => {
    const wrap = 10.3 + 1e-9;
    expect(plays([source(9, wrap), source(10.3, 10.4), source(10.4)])).toEqual([true, true, true]);
  });

  it('not one that is told to stop where it begins', () => {
    expect(plays([source(10.3, 10.3), source(10.3)])).toEqual([false, false]);
  });

  it('not when nothing sounds before it, or it is the start of its clip', () => {
    expect(plays([source(9, 10.2), source(10.3)])).toEqual([true, false]);
    expect(plays([source(10.1, 10.3, 0), source(10.3)])).toEqual([false, false]);
    expect(plays([source(9, 10.3), source(10.3, Infinity, 0)])).toEqual([true, false]);
  });

  it('looks at each source once: clips that overlap in a short loop, many passes ahead', () => {
    let readings = 0;
    const list = Array.from({ length: 36 }, (_, i) => {
      const startsAt = 10.1 + Math.floor(i / 3) / 100;
      return {
        get startsAt() {
          readings++;
          return startsAt;
        },
        stopsAt: startsAt + 0.01,
        elapsed: 1,
      };
    });
    expect(playsToHandover(list[35], list, 10)).toBe(false);
    expect(readings).toBeLessThan(36 * 36 * 4);
  });
});

describe('clipJoinTime', () => {
  const [currentTime, handover] = [10, 10.02];
  const at = (
    clipStartsAt: number,
    passBegins: number,
    passEnds?: number,
    ...leaving: StartedSource[]
  ) => clipJoinTime({ clipStartsAt, passBegins, passEnds, currentTime, handover, leaving });

  it('a clip the position is inside of joins at the handover', () => {
    expect(at(8, 10)).toBe(handover);
    // The player's clock is a sample ahead of the context's.
    expect(at(8, 10 + 1 / 22050)).toBe(handover);
  });

  it('a clip that begins now or later joins at its start', () => {
    expect(at(10, 10)).toBe(10);
    expect(at(10 - 1e-9, 10 + 1e-9)).toBe(10 + 1e-9);
    expect(at(10.005, 10)).toBe(10.005);
    expect(at(11, 10)).toBe(11);
  });

  it('not before the sources it takes over from have stopped', () => {
    expect(at(10.005, 10, undefined, source(9, handover))).toBe(handover);
    expect(at(11, 10, undefined, source(9, handover))).toBe(11);
    // It stops earlier: at its own end, or at the handover of an edit just before.
    expect(at(10.005, 10, undefined, source(9, 10.01), source(9, 10.007))).toBe(10.01);
  });

  it('a pass that is still to come begins on time, also mid-clip', () => {
    expect(at(8, 10.01)).toBe(10.01);
    // What leaves is of the pass before.
    expect(at(8, 10.01, undefined, source(9, 10.01))).toBe(10.01);
    expect(at(8, 10.5, undefined, source(9, handover))).toBe(10.5);
    // What leaves is of a later pass.
    expect(at(10.005, 10, 10.01, source(10.01, handover))).toBe(10.005);
    // It goes on over the wrap.
    expect(at(8, 10.01, undefined, source(9, 10.01), source(10.01, handover))).toBe(handover);
  });
});
