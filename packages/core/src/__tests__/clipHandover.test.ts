import { describe, expect, it } from 'vitest';
import { clipHandoverTime, isSameClipSound, type ClipSound } from '../clipHandover';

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
      const time = clipHandoverTime({ currentTime, sampleRate });
      expect(time - currentTime).toBeGreaterThanOrEqual(0.02 - 1e-9);
      expect(time - currentTime).toBeLessThan(0.021);
      expect(time * sampleRate).toBeCloseTo(Math.round(time * sampleRate), 5);
    }
  });

  it('is further ahead on a context with large buffers', () => {
    const at = (baseLatency?: number) =>
      clipHandoverTime({ currentTime: 0, sampleRate: 48000, baseLatency });
    expect(at(0.1)).toBeCloseTo(0.12, 4);
    expect(at(NaN)).toBe(at());
  });
});
