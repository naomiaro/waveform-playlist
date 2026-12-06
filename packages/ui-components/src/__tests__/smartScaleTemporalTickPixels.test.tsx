/**
 * #722: in the temporal scale, a tick's pixel is computed from its time, not
 * by adding a fractional pixel step in a loop. At 48000 Hz and 1000 samples
 * per pixel the accumulated step put the `0:02` label at pixel 95 for a time
 * that is at pixel 96.
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, cleanup } from '@testing-library/react';
import { ThemeProvider } from 'styled-components';
import { SmartScale } from '../components/SmartScale';
import { defaultTheme } from '../wfpl-theme';
import { WaveformViewInfoContext, type WaveformViewInfo } from '../contexts/WaveformViewInfo';
import { BeatsAndBarsProvider } from '../contexts/BeatsAndBars';

afterEach(cleanup);

const baseInfo: WaveformViewInfo = {
  sampleRate: 48000,
  samplesPerPixel: 1000,
  waveHeight: 80,
  timeScaleHeight: 15,
  barWidth: 1,
  barGap: 0,
  roundedBars: false,
  progressBarWidth: 1,
};

/** Every label's pixel, keyed by its text, as SmartScale hands them to `renderTick`. */
function labelPixels(info: Partial<WaveformViewInfo>, durationMs: number): Map<string, number> {
  const pixels = new Map<string, number>();
  render(
    <ThemeProvider theme={defaultTheme}>
      <WaveformViewInfoContext value={{ ...baseInfo, ...info }}>
        <SmartScale
          durationMs={durationMs}
          renderTick={(label, pix) => {
            pixels.set(label, pix);
            return null;
          }}
        />
      </WaveformViewInfoContext>
    </ThemeProvider>
  );
  return pixels;
}

/** The pixel of a time, in exact integer arithmetic (the floor of samples / samplesPerPixel). */
function exactPixel(ms: number, sampleRate: number, samplesPerPixel: number): number {
  return Number((BigInt(ms) * BigInt(sampleRate)) / (1000n * BigInt(samplesPerPixel)));
}

/** "m:ss" back to milliseconds. */
function labelMs(label: string): number {
  const [m, s] = label.split(':').map(Number);
  return (m * 60 + s) * 1000;
}

describe('SmartScale temporal tick pixels (#722)', () => {
  it('puts 0:02 at pixel 96 at 48000 Hz and 1000 samples per pixel', () => {
    const pixels = labelPixels({ sampleRate: 48000, samplesPerPixel: 1000 }, 10000);
    expect(pixels.get('0:02')).toBe(96);
  });

  it.each([
    [48000, 1000],
    [44100, 1000],
    [44100, 441],
    // `(ms / 1000) * pixPerSec` rounds twice and puts 2:27 at 15999 here.
    [48000, 441],
    [48000, 3000],
    [96000, 10000],
  ])('places every label at its exact pixel at %i Hz, %i samples per pixel', (sr, spp) => {
    const durationMs = 20 * 60 * 1000;
    const pixels = labelPixels({ sampleRate: sr, samplesPerPixel: spp }, durationMs);
    expect(pixels.size).toBeGreaterThan(20);
    const wrong = [...pixels]
      .filter(([label, pix]) => pix !== exactPixel(labelMs(label), sr, spp))
      .map(([label, pix]) => `${label}: ${pix}, exact ${exactPixel(labelMs(label), sr, spp)}`);
    expect(wrong).toEqual([]);
  });

  it('draws a label one pixel before the end of the scale, and none at the end', () => {
    // 10 s at 48 px per second is 480 px, so the 0:10 label (pixel 480) is past it.
    expect(labelPixels({}, 10000).has('0:10')).toBe(false);
    cleanup();
    // 10.001 s is 481 px wide, so pixel 480 is the last one.
    expect(labelPixels({}, 10001).get('0:10')).toBe(480);
  });

  // 180,000 ticks over 1,728,000 px: slow to mount in jsdom.
  it('still draws the labels of a 10 hour timeline', () => {
    const pixels = labelPixels({}, 10 * 60 * 60 * 1000);
    expect(pixels.get('599:58')).toBe(exactPixel(35_998_000, 48000, 1000));
  }, 30_000);

  it('draws no labels, and returns, for a duration that is not a number', () => {
    expect(labelPixels({}, NaN).size).toBe(0);
  });

  // The loop's bound by the duration has one step of slack (#934): a tick
  // just past the end can still be inside the width, which is rounded up.
  // 9.99 s at 1024 samples per pixel is 468.28 px, so 469 px wide, and the
  // 0:10 tick is at 468.75: pixel 468, the last one.
  it('draws a tick just past the duration when its pixel is inside the width', () => {
    expect(labelPixels({ samplesPerPixel: 1024 }, 9990).get('0:10')).toBe(468);
  });
});

// #934: a width that is not finite never ends `pix < widthX`, and
// `useVisibleChunkIndices` then counts chunks without end. Nor, in practice,
// does a duration far out of range end the loop (#1018). The count makes a
// loop that does not end fail here instead of hanging the run.
describe('SmartScale with a width that is not finite', () => {
  function countedFloor(): () => void {
    const floor = Math.floor;
    let calls = 0;
    const spy = vi.spyOn(Math, 'floor').mockImplementation((n: number) => {
      calls += 1;
      if (calls > 200_000) throw new Error('the tick loop did not end');
      return floor(n);
    });
    return () => spy.mockRestore();
  }

  function mount(info: Partial<WaveformViewInfo>, durationMs: number, beats: boolean) {
    const labels: string[] = [];
    const scale = (
      <SmartScale
        durationMs={durationMs}
        renderTick={(label) => {
          labels.push(label);
          return null;
        }}
      />
    );
    const { container } = render(
      <ThemeProvider theme={defaultTheme}>
        <WaveformViewInfoContext value={{ ...baseInfo, ...info }}>
          {beats ? (
            <BeatsAndBarsProvider bpm={120} timeSignature={[4, 4]} snapTo="beat">
              {scale}
            </BeatsAndBarsProvider>
          ) : (
            scale
          )}
        </WaveformViewInfoContext>
      </ThemeProvider>
    );
    return { labels, canvases: container.querySelectorAll('canvas').length };
  }

  it.each([
    ['an endless duration', {}, Infinity, false],
    ['an endless duration in beats', {}, Infinity, true],
    ['an endless sample rate', { sampleRate: Infinity }, 10000, false],
    ['a zoom of 0', { samplesPerPixel: 0 }, 10000, false],
    ['a zoom of 0 in beats', { samplesPerPixel: 0 }, 10000, true],
    ['a duration of 1e300 s', {}, 1e303, false],
    // One pixel wide, so a bound on the width alone would not end the loop.
    ['a duration of 1e300 s in one pixel', { samplesPerPixel: 1e305 }, 1e303, false],
  ])('draws nothing, and returns, for %s', (_name, info, durationMs, beats) => {
    const restore = countedFloor();
    try {
      expect(mount(info, durationMs, beats)).toEqual({ labels: [], canvases: 0 });
    } finally {
      restore();
    }
  });

  // A finite width of a pixel with a pixel that never advances: the loop ends
  // one step past the duration, where no tick is drawn any more.
  it.each([
    ['a zoom of 1e300', { samplesPerPixel: 1e300 }, 10000, false],
    ['a sample rate of 1e-9', { sampleRate: 1e-9 }, 10000, false],
    ['a zoom of 1e12 over an hour', { samplesPerPixel: 1e12 }, 3_600_000, false],
    ['a zoom of 1e300 in beats', { samplesPerPixel: 1e300 }, 10000, true],
    ['a sample rate of 1e-9 in beats', { sampleRate: 1e-9 }, 10000, true],
  ])('returns for %s', (_name, info, durationMs, beats) => {
    const restore = countedFloor();
    try {
      expect(mount(info, durationMs, beats).canvases).toBeLessThanOrEqual(1);
    } finally {
      restore();
    }
  });
});
