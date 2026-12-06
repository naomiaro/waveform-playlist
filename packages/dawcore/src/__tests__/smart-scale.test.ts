/**
 * #722: each temporal tick of `<daw-ruler>` is at the floor of its time's
 * samples / samplesPerPixel. `(ms / 1000) * pixPerSec` rounds twice and put
 * 2:27 at pixel 15999 at 48000 Hz and 441 samples per pixel.
 */
import { describe, it, expect, vi } from 'vitest';
import { computeTemporalTicks, getScaleInfo } from '../utils/smart-scale';

/** The pixel of a time, in exact integer arithmetic. */
function exactPixel(ms: number, sampleRate: number, samplesPerPixel: number): number {
  return Number((BigInt(ms) * BigInt(sampleRate)) / (1000n * BigInt(samplesPerPixel)));
}

/** "m:ss" back to milliseconds. */
function labelMs(label: string): number {
  const [m, s] = label.split(':').map(Number);
  return (m * 60 + s) * 1000;
}

describe('computeTemporalTicks pixels (#722)', () => {
  it('puts 2:27 at pixel 16000 at 48000 Hz and 441 samples per pixel', () => {
    const { labels } = computeTemporalTicks(441, 48000, 20 * 60, 30);
    expect(labels.find((l) => l.text === '2:27')?.pix).toBe(16000);
  });

  it.each([
    [48000, 1000],
    [44100, 1000],
    [44100, 441],
    [48000, 441],
    [96000, 441],
    [48000, 3000],
  ])('places every label at its exact pixel at %i Hz, %i samples per pixel', (sr, spp) => {
    const { labels } = computeTemporalTicks(spp, sr, 20 * 60, 30);
    expect(labels.length).toBeGreaterThan(20);
    const wrong = labels
      .filter(({ text, pix }) => pix !== exactPixel(labelMs(text), sr, spp))
      .map(({ text, pix }) => `${text}: ${pix}, exact ${exactPixel(labelMs(text), sr, spp)}`);
    expect(wrong).toEqual([]);
  });

  it.each([
    [48000, 1024],
    [96000, 1024],
    [44100, 1024],
  ])('places every tick mark at its exact pixel at %i Hz, %i samples per pixel', (sr, spp) => {
    const durationSeconds = 20 * 60;
    const { canvasInfo, widthX } = computeTemporalTicks(spp, sr, durationSeconds, 30);
    const { smallStep } = getScaleInfo(spp);
    const expected: number[] = [];
    for (let ms = 0; exactPixel(ms, sr, spp) < widthX; ms += smallStep) {
      expected.push(exactPixel(ms, sr, spp));
    }
    expect([...canvasInfo.keys()]).toEqual(expected);
  });

  it('draws a tick one pixel before the end of the ruler, and none at the end', () => {
    // 10 s at 48 px per second is 480 px, so the 0:10 tick (pixel 480) is past it.
    expect(computeTemporalTicks(1000, 48000, 10, 30).labels.map((l) => l.text)).not.toContain(
      '0:10'
    );
    // 10.001 s is 481 px wide, so pixel 480 is the last one.
    const { labels } = computeTemporalTicks(1000, 48000, 10.001, 30);
    expect(labels[labels.length - 1]).toEqual({
      pix: 480,
      text: '0:10',
    });
  });

  it('returns no ticks for a duration that is not a number', () => {
    const { labels, canvasInfo } = computeTemporalTicks(1000, 48000, NaN, 30);
    expect(labels).toEqual([]);
    expect(canvasInfo.size).toBe(0);
  });

  // #934: a width that is not finite never ends `pix < widthX`, and neither,
  // in practice, does a duration far out of range (#1018). The count makes a
  // loop that does not end fail here instead of hanging the run.
  it.each([
    ['an endless duration', 1000, 48000, Infinity],
    ['an endless sample rate', 1000, Infinity, 10],
    ['a zoom of 0', 0, 48000, 10],
    ['a duration of 1e300 s', 1024, 48000, 1e300],
    // One pixel wide, so a bound on the width alone would not end the loop.
    ['a duration of 1e300 s in one pixel', 1e305, 48000, 1e300],
  ])('returns an empty ruler of width 0 for %s', (_name, spp, sr, duration) => {
    const floor = Math.floor;
    let calls = 0;
    const spy = vi.spyOn(Math, 'floor').mockImplementation((n: number) => {
      calls += 1;
      if (calls > 100_000) throw new Error('the tick loop did not end');
      return floor(n);
    });
    try {
      const { labels, canvasInfo, widthX } = computeTemporalTicks(spp, sr, duration, 30);
      expect(labels).toEqual([]);
      expect(canvasInfo.size).toBe(0);
      expect(widthX).toBe(0);
    } finally {
      spy.mockRestore();
    }
  });

  // #934: a finite width of a pixel or two with a pixel that never advances
  // (a zoom or a sample rate far out of range) ran the loop for as many steps
  // as the numbers allow. A tick more than one step past the duration is
  // never drawn, so the loop ends there.
  it.each([
    ['a zoom of 1e300', 1e300, 48000, 10],
    ['a sample rate of 1e-9', 1024, 1e-9, 10],
    ['a zoom of 1e12 over an hour', 1e12, 48000, 3600],
  ])('ends after the duration for %s', (_name, spp, sr, duration) => {
    const floor = Math.floor;
    let calls = 0;
    const spy = vi.spyOn(Math, 'floor').mockImplementation((n: number) => {
      calls += 1;
      if (calls > 100_000) throw new Error('the tick loop did not end');
      return floor(n);
    });
    try {
      const { canvasInfo, widthX } = computeTemporalTicks(spp, sr, duration, 30);
      expect(widthX).toBe(1);
      expect([...canvasInfo.keys()]).toEqual([0]);
    } finally {
      spy.mockRestore();
    }
  });

  it('still draws every tick of a 10 hour timeline at the finest step', () => {
    // 100 ms a tick at 128 samples per pixel: 360,000 ticks, the last at 9:59:59.9.
    const { labels, canvasInfo, widthX } = computeTemporalTicks(128, 48000, 36000, 30);
    expect(widthX).toBe(13_500_000);
    expect(canvasInfo.size).toBe(360_000);
    expect(labels[labels.length - 1].text).toBe('599:59');
  });

  it.each([8.2, 64.6, 128.2, 0.6])(
    'still draws the tick at the end of %s s when the width leaves it a pixel',
    (duration) => {
      // 48000 Hz at 1024 (a tick every 200 ms): these ends are on a tick and
      // inside a pixel, so the tick at the end time is the last one, also
      // where `duration * 1000` is just below it (64.6 * 1000 is 64599.99…).
      const { canvasInfo } = computeTemporalTicks(1024, 48000, duration, 30);
      const endPixel = Math.floor((Math.round(duration * 1000) * 48000) / (1000 * 1024));
      expect(Math.max(...canvasInfo.keys())).toBe(endPixel);
    }
  );
});
