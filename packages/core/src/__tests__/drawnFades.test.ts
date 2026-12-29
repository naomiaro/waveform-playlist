import { describe, expect, it } from 'vitest';
import { beatsAxis } from '../beatsAxis';
import { drawnClipFades } from '../drawnFades';
import { timeAxis } from '../timelineAxis';

const evenTime = (sampleRate: number, samplesPerPixel: number) =>
  timeAxis.create({ tempos: [], sampleRate, samplesPerPixel });
const fades = (fadeIn: number, fadeOut: number) => ({
  fadeIn: { duration: fadeIn },
  fadeOut: { duration: fadeOut },
});

describe('drawnClipFades on even time', () => {
  it('rounds the length of each fade down, wherever the clip starts', () => {
    // 1 s is 441 px and 0.5 s 220.5; 16.9 - 15.9 is a step of the double under 1 s.
    const drawn = drawnClipFades(
      { start: 15.9, duration: 10, ...fades(1, 0.5) },
      evenTime(44100, 100)
    );
    expect(drawn).toEqual({ fadeIn: { width: 441 }, fadeOut: { width: 220 } });
  });

  it('measures the shortened lengths', () => {
    // 3 s + 1 s in a 2 s clip play 1.5 s and 0.5 s.
    const drawn = drawnClipFades({ start: 0, duration: 2, ...fades(3, 1) }, evenTime(48000, 48));
    expect(drawn).toEqual({ fadeIn: { width: 1500 }, fadeOut: { width: 500 } });
  });

  it('is 0 for no fade and for a zoom or rate that is not a number above 0', () => {
    const none = { fadeIn: { width: 0 }, fadeOut: { width: 0 } };
    const clip = { start: 0, duration: 10, fadeIn: null };
    expect(drawnClipFades(clip, evenTime(44100, 100))).toEqual(none);
    for (const [rate, zoom] of [
      [44100, 0],
      [NaN, 100],
      [-44100, 100],
    ]) {
      expect(drawnClipFades({ ...clip, ...fades(1, 1) }, evenTime(rate, zoom))).toEqual(none);
    }
  });
});

describe('drawnClipFades on even bars', () => {
  // 100 px a beat; 60 bpm, and 120 from beat 1 on.
  const axis = beatsAxis.create({
    tempos: [
      { beat: 0, bpm: 60 },
      { beat: 1, bpm: 120 },
    ],
    sampleRate: 48000,
    samplesPerPixel: 240,
  });

  it('is as wide as the beats of the fade, and spreads its time by the tempo', () => {
    // From 0 to 2 s: beat 0 to 3. The first half of its time is one beat.
    const { fadeIn, fadeOut } = drawnClipFades({ start: 0, duration: 4, ...fades(2, 1) }, axis);
    expect(fadeIn.width).toBe(300);
    expect(fadeIn.xAt?.(0)).toBeCloseTo(0, 9);
    expect(fadeIn.xAt?.(0.5)).toBeCloseTo(100, 9);
    expect(fadeIn.xAt?.(1)).toBeCloseTo(300, 9);
    expect(fadeOut.width).toBe(200);
    expect(fadeOut.xAt?.(0.5)).toBeCloseTo(100, 9);
  });

  it('a fade over the whole clip ends with it, wherever between two pixels it starts', () => {
    for (let i = 0; i < 200; i++) {
      const clip = { start: 0.6 + i * 0.00137, duration: 0.7313 };
      const { width } = axis.clipBox(clip);
      const { fadeIn } = drawnClipFades({ ...clip, ...fades(clip.duration, 0) }, axis);
      const { fadeOut } = drawnClipFades({ ...clip, ...fades(0, clip.duration) }, axis);
      for (const fade of [fadeIn, fadeOut]) {
        expect(fade.width, `start ${clip.start}`).toBe(width);
        expect(fade.xAt?.(1)).toBeCloseTo(width, 6);
      }
    }
  });

  it('is 0 without fades', () => {
    expect(drawnClipFades({ start: 1, duration: 2 }, axis)).toEqual({
      fadeIn: { width: 0 },
      fadeOut: { width: 0 },
    });
  });
});
