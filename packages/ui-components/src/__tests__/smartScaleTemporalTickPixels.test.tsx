/**
 * SmartScale computes the ticks of the visible chunks only, from core's
 * `computeTimeTicks` and `computeMusicalTicks`. The tick table and the label
 * format are core's (and tested there); these tests go through SmartScale's
 * own surface: each label is at the pixel of its nearest sample, where a clip
 * at its time is drawn (#722), a timeline of any length returns (#1018), and
 * the label spacing follows the font size.
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, cleanup } from '@testing-library/react';
import { ThemeProvider } from 'styled-components';
import { SmartScale } from '../components/SmartScale';
import { defaultTheme } from '../wfpl-theme';
import { WaveformViewInfoContext, type WaveformViewInfo } from '../contexts/WaveformViewInfo';
import { BeatsAndBarsProvider } from '../contexts/BeatsAndBars';

// The real hook unless a test names the visible chunks (a scroll position far
// along the timeline, without a scroll container in jsdom).
let mockedChunks: number[] | null = null;
vi.mock('../contexts/ScrollViewport', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../contexts/ScrollViewport')>();
  return {
    ...actual,
    useVisibleChunkIndices: (...args: Parameters<typeof actual.useVisibleChunkIndices>) =>
      mockedChunks ?? actual.useVisibleChunkIndices(...args),
  };
});

afterEach(() => {
  cleanup();
  mockedChunks = null;
  document.documentElement.style.fontSize = '';
});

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

interface MountOptions {
  info?: Partial<WaveformViewInfo>;
  durationMs: number;
  labelCharWidth?: number;
}

/** Every label's pixel, keyed by its text, as SmartScale hands them to `renderTick`. */
function labelPixels({ info, durationMs, labelCharWidth }: MountOptions): Map<string, number> {
  const pixels = new Map<string, number>();
  render(
    <ThemeProvider theme={defaultTheme}>
      <WaveformViewInfoContext value={{ ...baseInfo, ...info }}>
        <SmartScale
          durationMs={durationMs}
          labelCharWidth={labelCharWidth}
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

/** "m:ss" or "h:mm:ss", with an optional ".d…", as a fraction of a second: [numerator, denominator]. */
function labelSeconds(label: string): [bigint, bigint] {
  const [whole, fraction = ''] = label.split('.');
  const seconds = whole.split(':').reduce((total, part) => total * 60n + BigInt(part), 0n);
  const den = 10n ** BigInt(fraction.length);
  return [seconds * den + BigInt(fraction || '0'), den];
}

/**
 * The pixel of a label's time in integers: its nearest sample (ties up), the
 * sample a clip starting at that time is at, then the floor over the zoom.
 */
function samplePixel(label: string, sampleRate: number, samplesPerPixel: number): number {
  const [num, den] = labelSeconds(label);
  const sample = (2n * num * BigInt(sampleRate) + den) / (2n * den);
  return Number(sample / BigInt(samplesPerPixel));
}

describe('SmartScale time labels (#722)', () => {
  it('puts 0:05 at pixel 240 at 48000 Hz and 1000 samples per pixel', () => {
    const pixels = labelPixels({ durationMs: 10000 });
    expect(pixels.get('0:05')).toBe(240);
  });

  it.each<[number, number, number[] | null]>([
    // [sample rate, samples per pixel, visible chunks (null: the initial range)]
    [48000, 1000, null],
    [44100, 1000, null],
    [44100, 441, null],
    [48000, 441, [15, 16]],
    [48000, 3000, null],
    [96000, 10000, null],
    [48000, 128, [40, 41]],
    // A minor step of 1/20 s is 1102.5 samples here: half its labels round up.
    [22050, 4, null],
  ])('places every label at its sample pixel at %i Hz, %i samples per pixel', (sr, spp, chunks) => {
    mockedChunks = chunks;
    const durationMs = 20 * 60 * 1000;
    const pixels = labelPixels({ info: { sampleRate: sr, samplesPerPixel: spp }, durationMs });
    expect(pixels.size).toBeGreaterThan(3);
    const wrong = [...pixels]
      .filter(([label, pix]) => pix !== samplePixel(label, sr, spp))
      .map(([label, pix]) => `${label}: ${pix}, expected ${samplePixel(label, sr, spp)}`);
    expect(wrong).toEqual([]);
  });

  // 0:00.15 is sample 3307.5 at 22050 Hz: drawn at sample 3308, pixel 827, where
  // a clip starting at 0.15 s is drawn; its exact position (826.875) floors to 826.
  it('puts 0:00.15 at pixel 827 at 22050 Hz and 4 samples per pixel', () => {
    const pixels = labelPixels({
      info: { sampleRate: 22050, samplesPerPixel: 4 },
      durationMs: 5000,
    });
    expect(pixels.get('0:00.15')).toBe(827);
  });

  // `(ms / 1000) * pixPerSec` rounds twice and puts 2:27 at 15999 here.
  it('puts 2:27 at pixel 16000 at 48000 Hz and 441 samples per pixel', () => {
    mockedChunks = [16];
    const pixels = labelPixels({
      info: { sampleRate: 48000, samplesPerPixel: 441 },
      durationMs: 20 * 60 * 1000,
    });
    expect(pixels.get('2:27')).toBe(16000);
  });

  it('draws a label one pixel before the end of the scale, and none at the end', () => {
    // 10 s at 48 px per second is 480 px, so the 0:10 label (pixel 480) is past it.
    expect(labelPixels({ durationMs: 10000 }).has('0:10')).toBe(false);
    cleanup();
    // 10.001 s is 481 px wide, so pixel 480 is the last one.
    expect(labelPixels({ durationMs: 10001 }).get('0:10')).toBe(480);
  });

  it('draws no labels, and returns, for a duration that is not a number', () => {
    expect(labelPixels({ durationMs: NaN }).size).toBe(0);
  });

  it('labels the end of a 10 hour timeline at the finest zoom, in its chunk', () => {
    // 10 h at 128 samples per pixel is 13,500,000 px; chunk 13499 is the last.
    mockedChunks = [13499];
    const { getByText } = render(
      <ThemeProvider theme={defaultTheme}>
        <WaveformViewInfoContext value={{ ...baseInfo, samplesPerPixel: 128 }}>
          <SmartScale durationMs={10 * 60 * 60 * 1000} />
        </WaveformViewInfoContext>
      </ThemeProvider>
    );
    // 35998 s × 48000 / 128 = 13,499,250, and the label is 2 px right of its tick.
    expect(getByText('9:59:58.0').style.left).toBe('13499252px');
  });
});

describe('SmartScale label spacing follows the label font size', () => {
  // At 48000 Hz and 128 samples per pixel a minor (half-second) label is
  // 187.5 px from its neighbours: a wide enough label leaves the minors out.
  const options = { info: { samplesPerPixel: 128 }, durationMs: 5000 };

  it('labels the minor ticks at the default size', () => {
    expect(labelPixels(options).has('0:00.5')).toBe(true);
  });

  it('spaces the labels for the character width the app gives', () => {
    expect(labelPixels({ ...options, labelCharWidth: 40 }).has('0:00.5')).toBe(false);
  });

  it("spaces the labels for the page's root font size", () => {
    document.documentElement.style.fontSize = '120px';
    expect(labelPixels(options).has('0:00.5')).toBe(false);
  });

  // Core's own fallback for such a width is 7 px, which would show the minors
  // at a 120 px root font.
  it.each([0, NaN, -5])('takes its default width for a labelCharWidth of %s', (charWidth) => {
    document.documentElement.style.fontSize = '120px';
    expect(labelPixels({ ...options, labelCharWidth: charWidth }).has('0:00.5')).toBe(false);
  });
});

// #934, #1018: a width that is not finite, a zoom out of range, or a duration
// far out of range must return. The count makes a loop that does not end fail
// here instead of hanging the run.
describe('SmartScale with numbers out of range', () => {
  function withCountedFloor<T>(run: () => T): T {
    const floor = Math.floor;
    let calls = 0;
    const spy = vi.spyOn(Math, 'floor').mockImplementation((n: number) => {
      calls += 1;
      if (calls > 200_000) throw new Error('the tick loop did not end');
      return floor(n);
    });
    try {
      return run();
    } finally {
      spy.mockRestore();
    }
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
            <BeatsAndBarsProvider bpm={120} timeSignature={[4, 4]}>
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
  ])('draws nothing, and returns, for %s', (_name, info, durationMs, beats) => {
    expect(withCountedFloor(() => mount(info, durationMs, beats))).toEqual({
      labels: [],
      canvases: 0,
    });
  });

  // A width of a pixel or so, with a step far under a pixel.
  it.each([
    ['a zoom of 1e300', { samplesPerPixel: 1e300 }, 10000, false],
    ['a sample rate of 1e-9', { sampleRate: 1e-9 }, 10000, false],
    ['a zoom of 1e12 over an hour', { samplesPerPixel: 1e12 }, 3_600_000, false],
    ['a zoom of 1e300 in beats', { samplesPerPixel: 1e300 }, 10000, true],
    ['a sample rate of 1e-9 in beats', { sampleRate: 1e-9 }, 10000, true],
    // One pixel wide, so a bound on the width alone would not end the loop.
    ['a duration of 1e300 s in one pixel', { samplesPerPixel: 1e305 }, 1e303, false],
  ])('returns for %s', (_name, info, durationMs, beats) => {
    expect(withCountedFloor(() => mount(info, durationMs, beats)).canvases).toBeLessThanOrEqual(1);
  });

  it('draws the first chunks of a duration of 1e300 s, and returns', () => {
    const { labels, canvases } = withCountedFloor(() => mount({}, 1e303, false));
    // The initial range: 2.5 window widths (1024 in jsdom) from pixel 0.
    expect(canvases).toBe(3);
    expect(labels).toContain('0:00');
  });

  it('draws the first chunks of a duration of 1e12 s in beats, and returns', () => {
    const { labels, canvases } = withCountedFloor(() => mount({}, 1e15, true));
    expect(canvases).toBe(3);
    expect(labels).toContain('1');
  });
});

describe('a width that is not a finite number above 0 is an empty scale', () => {
  it.each([Infinity, Number.NaN, -1000])(
    'draws 0 px wide for a duration of %s ms',
    (durationMs) => {
      const { container } = render(
        <ThemeProvider theme={defaultTheme}>
          <WaveformViewInfoContext value={baseInfo}>
            <SmartScale durationMs={durationMs} />
          </WaveformViewInfoContext>
        </ThemeProvider>
      );
      expect((container.firstElementChild as HTMLElement).style.width).toBe('0px');
    }
  );
});
