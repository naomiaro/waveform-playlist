import { describe, it, expect } from 'vitest';
import { clipFadeLengths, clipFadePixelWidths, scheduleClipFades } from '../clipFades';

describe('clipFadeLengths', () => {
  it('keeps fades that fit in the clip', () => {
    expect(clipFadeLengths(4, { duration: 1 }, { duration: 2, type: 'linear' })).toEqual({
      fadeIn: 1,
      fadeOut: 2,
    });
  });

  it('keeps fades that together are exactly the clip', () => {
    expect(clipFadeLengths(3, { duration: 1 }, { duration: 2 })).toEqual({ fadeIn: 1, fadeOut: 2 });
  });

  it('shortens fades that together are longer than the clip in proportion', () => {
    const lengths = clipFadeLengths(2, { duration: 3 }, { duration: 1 });
    expect(lengths.fadeIn).toBeCloseTo(1.5, 12);
    expect(lengths.fadeOut).toBeCloseTo(0.5, 12);
    expect(lengths.fadeIn + lengths.fadeOut).toBeCloseTo(2, 12);
  });

  it('shortens one fade longer than the clip to the clip', () => {
    expect(clipFadeLengths(2, { duration: 5 }, null)).toEqual({ fadeIn: 2, fadeOut: 0 });
  });

  it('counts a missing fade, and one whose duration is not a finite number above 0, as 0', () => {
    expect(clipFadeLengths(2, undefined, null)).toEqual({ fadeIn: 0, fadeOut: 0 });
    expect(clipFadeLengths(2, { duration: -1 }, { duration: NaN })).toEqual({
      fadeIn: 0,
      fadeOut: 0,
    });
    expect(clipFadeLengths(2, { duration: Infinity }, { duration: 0 })).toEqual({
      fadeIn: 0,
      fadeOut: 0,
    });
  });

  it('gives a clip with no end its fade-in and no fade-out', () => {
    expect(clipFadeLengths(Infinity, { duration: 1 }, { duration: 2 })).toEqual({
      fadeIn: 1,
      fadeOut: 0,
    });
  });

  it('gives a clip of no length, or of a length that is not a number of 0 or more, no fades', () => {
    for (const duration of [0, -1, NaN, -Infinity]) {
      expect(clipFadeLengths(duration, { duration: 1 }, { duration: 1 })).toEqual({
        fadeIn: 0,
        fadeOut: 0,
      });
    }
  });

  it('is the length scheduleClipFades plays: shortened fades meet at the same time', () => {
    const times: number[] = [];
    const param = {
      setValueAtTime: () => {},
      linearRampToValueAtTime: (_v: number, t: number) => times.push(t),
      exponentialRampToValueAtTime: () => {},
      setValueCurveAtTime: () => {},
    } as unknown as AudioParam;
    scheduleClipFades(param, {
      startTime: 0,
      clipDuration: 2,
      gain: 1,
      fadeIn: { duration: 3, type: 'linear' },
      fadeOut: { duration: 1, type: 'linear' },
    });
    const lengths = clipFadeLengths(2, { duration: 3 }, { duration: 1 });
    // The fade-in's ramp ends at its length, the fade-out's at the clip's end.
    expect(times[0]).toBeCloseTo(lengths.fadeIn, 12);
    expect(times[1]).toBeCloseTo(2, 12);
  });
});

describe('clipFadePixelWidths', () => {
  it('floors each fade length in samples over the zoom', () => {
    // 1 s at 44100 Hz, 100 samples per pixel: 441 px; 0.5 s: 220.5, drawn 220
    expect(clipFadePixelWidths(10, { duration: 1 }, { duration: 0.5 }, 44100, 100)).toEqual({
      fadeIn: 441,
      fadeOut: 220,
    });
  });

  it('measures the shortened lengths', () => {
    // 3 s + 1 s in a 2 s clip play 1.5 s and 0.5 s: 1500 and 500 px at 1000 samples a second per pixel
    expect(clipFadePixelWidths(2, { duration: 3 }, { duration: 1 }, 48000, 48)).toEqual({
      fadeIn: 1500,
      fadeOut: 500,
    });
  });

  it('is 0 for no fade and for a zoom or rate that is not a number above 0', () => {
    expect(clipFadePixelWidths(10, null, undefined, 44100, 100)).toEqual({ fadeIn: 0, fadeOut: 0 });
    expect(clipFadePixelWidths(10, { duration: 1 }, { duration: 1 }, 44100, 0)).toEqual({
      fadeIn: 0,
      fadeOut: 0,
    });
    expect(clipFadePixelWidths(10, { duration: 1 }, { duration: 1 }, NaN, 100)).toEqual({
      fadeIn: 0,
      fadeOut: 0,
    });
    expect(clipFadePixelWidths(10, { duration: 1 }, { duration: 1 }, -44100, 100)).toEqual({
      fadeIn: 0,
      fadeOut: 0,
    });
  });
});
