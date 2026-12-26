import { describe, it, expect, beforeAll, vi, beforeEach, afterEach } from 'vitest';
import { MAX_CANVAS_WIDTH } from '@waveform-playlist/core';
import type { DawWaveformElement, WaveformSegment } from '../elements/daw-waveform';

// #819: a bar and gap that come to a fractional number of pixels step by
// whole peaks (core's barStep: rounded up, at least 1), in every draw path of
// <daw-waveform>: the full draw, the redraw of changed peaks and segments.
// A fractional step read a bar's peaks from the middle of a min/max pair.

let rafCallbacks: Array<(time: number) => void>;

function flushRaf() {
  const cbs = rafCallbacks.splice(0);
  cbs.forEach((cb) => cb(performance.now()));
}

function createMockCtx() {
  return {
    clearRect: vi.fn(),
    resetTransform: vi.fn(),
    save: vi.fn(),
    restore: vi.fn(),
    clip: vi.fn(),
    scale: vi.fn(),
    fillRect: vi.fn(),
    beginPath: vi.fn(),
    rect: vi.fn(),
    fill: vi.fn(),
    fillStyle: '',
  };
}

beforeAll(async () => {
  await import('../elements/daw-waveform');
});

let el: DawWaveformElement | null = null;

async function mountWaveform(setup: (el: DawWaveformElement) => void): Promise<DawWaveformElement> {
  const created = document.createElement('daw-waveform') as DawWaveformElement;
  el = created;
  setup(created);
  document.body.appendChild(created);
  await new Promise((r) => setTimeout(r, 50));
  return created;
}

function mockCanvas(wf: DawWaveformElement): ReturnType<typeof createMockCtx> {
  const ctx = createMockCtx();
  const canvas = wf.shadowRoot!.querySelector('canvas')!;
  vi.spyOn(canvas, 'getContext').mockReturnValue(ctx as unknown as CanvasRenderingContext2D);
  return ctx;
}

beforeEach(() => {
  rafCallbacks = [];
  vi.stubGlobal(
    'requestAnimationFrame',
    vi.fn((cb: (time: number) => void) => {
      rafCallbacks.push(cb);
      return rafCallbacks.length;
    })
  );
  vi.stubGlobal('cancelAnimationFrame', vi.fn());
  vi.stubGlobal('devicePixelRatio', 1);
});

afterEach(() => {
  el?.remove();
  el = null;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

// Peaks of growing size, so a bar that read the wrong peaks has another height.
// 16-bit: peak i is ±(i + 1) * 4096, a quarter of full scale per 2 peaks.
function growingPeaks(count: number): Int16Array {
  const peaks = new Int16Array(count * 2);
  for (let i = 0; i < count; i++) {
    peaks[i * 2] = -(i + 1) * 4096;
    peaks[i * 2 + 1] = (i + 1) * 4096;
  }
  return peaks;
}

function bars(ctx: ReturnType<typeof createMockCtx>) {
  return ctx.fillRect.mock.calls.map(([x, , width, height]) => ({ x, width, height }));
}

// waveHeight 64 → half height 32; peak i spans (i + 1) / 8 of it on each side.
const EXPECTED = [
  { x: 0, width: 1.5, height: 16 }, // peaks 0-1: max 2/8
  { x: 2, width: 1.5, height: 32 }, // peaks 2-3: max 4/8
];

describe('<daw-waveform> bar step for a fractional bar width', () => {
  it('steps by whole peaks in a full draw', async () => {
    const wf = await mountWaveform((w) => {
      w.length = 4;
      w.waveHeight = 64;
      w.barWidth = 1.5;
      w.barGap = 0;
    });
    const ctx = mockCanvas(wf);

    wf.peaks = growingPeaks(4);
    flushRaf();

    expect(bars(ctx)).toEqual(EXPECTED);
  });

  it('draws the same bars when only changed peaks are redrawn', async () => {
    const wf = await mountWaveform((w) => {
      w.length = 4;
      w.waveHeight = 64;
      w.barWidth = 1.5;
      w.barGap = 0;
    });
    const ctx = mockCanvas(wf);

    flushRaf(); // the first draw of a canvas is a whole one
    wf.setPeaksQuiet(growingPeaks(4));
    wf.updatePeaks(2, 4);
    flushRaf();

    expect(bars(ctx)).toEqual([EXPECTED[1]]);
  });

  it('steps by whole peaks in segment mode', async () => {
    const wf = await mountWaveform((w) => {
      w.length = 4;
      w.waveHeight = 64;
      w.barWidth = 1.5;
      w.barGap = 0;
      w.segments = [{ peakStart: 0, peakEnd: 4, pixelStart: 0, pixelEnd: 4 }];
    });
    const ctx = mockCanvas(wf);

    wf.peaks = growingPeaks(4);
    flushRaf();

    expect(bars(ctx)).toEqual(EXPECTED);
  });
});

describe('<daw-waveform> bars over segments', () => {
  async function drawnBars(
    segments: WaveformSegment[],
    length: number,
    peaks = growingPeaks(length),
    barWidth = 4
  ) {
    const wf = await mountWaveform((w) => {
      w.length = length;
      w.waveHeight = 64;
      w.barWidth = barWidth;
      w.barGap = 6 - barWidth;
      w.visibleStart = 0;
      w.visibleEnd = 2000;
    });
    const ctxs = [...wf.shadowRoot!.querySelectorAll('canvas')].map((canvas) => {
      const ctx = createMockCtx();
      vi.spyOn(canvas, 'getContext').mockReturnValue(ctx as unknown as CanvasRenderingContext2D);
      return ctx;
    });
    wf.segments = segments;
    wf.peaks = peaks;
    await wf.updateComplete;
    flushRaf();
    return ctxs.map((ctx) => bars(ctx));
  }

  it('stand on one grid across segments and canvases, each of all it covers', async () => {
    const edges = [0, 7.5, 20, 33, 1010];
    const segments = edges.slice(1).map((end, i) => ({
      peakStart: edges[i],
      peakEnd: end,
      pixelStart: edges[i],
      pixelEnd: end,
    }));
    const [first, second] = await drawnBars(segments, 1010);
    const grid = Array.from({ length: 169 }, (_, i) => 6 * i);
    expect(first.map(({ x }) => x)).toEqual(grid.filter((x) => x < 1000));
    // The bar at 996 fills its 4 pixels, none of them on the next canvas.
    expect(second.map(({ x }) => x)).toEqual([2, 8]);
    // As with no segments, the peaks of the bar at 6 on both sides of 7.5 among them.
    const [whole] = await drawnBars([{ ...segments[0], peakEnd: 1010, pixelEnd: 1010 }], 1010);
    expect(first).toEqual(whole);
  });

  it('are drawn on both canvases where they cross from one to the next', async () => {
    const whole = { peakStart: 0, peakEnd: 1010, pixelStart: 0, pixelEnd: 1010 };
    const [first, second] = await drawnBars([whole], 1010, growingPeaks(1010), 5);
    const last = first[first.length - 1];
    expect(last.x).toBe(996);
    expect(second.map(({ x }) => x)).toEqual([-4, 2, 8]);
    expect(second[0]).toEqual({ ...last, x: -4 });
  });

  it('take in the peaks under the gap after them', async () => {
    const peaks = new Int16Array(24);
    peaks[2 * 5 + 1] = 16384;
    const whole = { peakStart: 0, peakEnd: 12, pixelStart: 0, pixelEnd: 12 };
    const [drawn] = await drawnBars([whole], 12, peaks);
    expect(drawn.map(({ height }) => height)).toEqual([16, 0]);
  });

  it('take in no peak for a place a hair past its edge', async () => {
    const upTo = (peakEnd: number) => [{ peakStart: 0, peakEnd, pixelStart: 0, pixelEnd: 12 }];
    const falling = growingPeaks(6)
      .reverse()
      .map((value) => -value);
    for (const peaks of [growingPeaks(6), falling]) {
      const exact = await drawnBars(upTo(4), 12, peaks);
      expect(await drawnBars(upTo(4 + 1e-9), 12, peaks)).toEqual(exact);
      expect(await drawnBars(upTo(4 - 1e-9), 12, peaks)).toEqual(exact);
    }
  });

  it('draws nothing for no segments, or one of no width', async () => {
    expect(await drawnBars([], 12)).toEqual([[]]);
    const none = { peakStart: 0, peakEnd: 3, pixelStart: 5, pixelEnd: 5 };
    expect(await drawnBars([none], 12)).toEqual([[]]);
    const some = { peakStart: 3, peakEnd: 12, pixelStart: 5, pixelEnd: 12 };
    expect(
      (await drawnBars([none, some, { ...none, pixelStart: 12, pixelEnd: 12 }], 12))[0]
    ).toHaveLength(2);
  });
});

describe('<daw-waveform> redraw of changed peaks at a chunk boundary', () => {
  it('redraws a bar that reaches a fraction of a pixel into the next chunk there too', async () => {
    // barWidth 6.5 steps by 7: the bar at 994 covers 994 to 1000.5, half a
    // pixel of chunk 1 (chunks are 1000 px). A full draw paints that half
    // pixel; the redraw of only that bar's peaks has to clear and draw it too.
    const wf = await mountWaveform((w) => {
      w.length = 1010;
      w.waveHeight = 64;
      w.barWidth = 6.5;
      w.barGap = 0;
      w.visibleStart = 0;
      w.visibleEnd = 2000;
    });
    const canvases = [...wf.shadowRoot!.querySelectorAll('canvas')];
    expect(canvases.length).toBe(2);
    const ctxs = canvases.map((canvas) => {
      const ctx = createMockCtx();
      vi.spyOn(canvas, 'getContext').mockReturnValue(ctx as unknown as CanvasRenderingContext2D);
      return ctx;
    });

    flushRaf(); // the first draw of a canvas is a whole one
    ctxs[1].clearRect.mockClear();
    wf.setPeaksQuiet(growingPeaks(1010));
    wf.updatePeaks(994, 995);
    flushRaf();

    expect(ctxs[1].clearRect).toHaveBeenCalled();
    // On chunk 1 the bar is drawn at its chunk-local x, 994 - 1000.
    expect(bars(ctxs[1]).map(({ x, width }) => ({ x, width }))).toEqual([{ x: -6, width: 6.5 }]);
  });
});

describe('<daw-waveform> full redraw of a long clip (#1262)', () => {
  // A Set holds at most 2^24 entries: a stereo clip of 6 minutes at one sample
  // per pixel has more peaks than that.
  it('takes more peaks than a Set can hold', async () => {
    const count = 2 ** 24 + 10;
    const wf = await mountWaveform((w) => {
      w.length = count;
      w.waveHeight = 64;
    });
    const ctx = mockCanvas(wf);
    const peaks = new Int8Array(count * 2);
    peaks.fill(64, 0, 2 * MAX_CANVAS_WIDTH);
    wf.peaks = peaks;
    flushRaf();
    expect(ctx.fillRect.mock.calls.length).toBeGreaterThanOrEqual(MAX_CANVAS_WIDTH);
  });

  // The same bars are drawn as when every peak is marked by its index
  // (`updatePeaks` over all of them), on canvases that are cleared whole.
  it.each([
    [1, 0, 2500],
    [2, 1, 2500],
    [1.5, 0, 2500],
    [3, 4, 2500],
    [2, 1, 1001],
    [2, 1, 1000],
    [2, 1, 999],
    [1, 0, 1],
  ])('bar width %d, gap %d, %d peaks: as when each peak is marked', async (width, gap, count) => {
    const wf = await mountWaveform((w) => {
      w.length = 3000;
      w.barWidth = width;
      w.barGap = gap;
      w.waveHeight = 64;
      w.visibleStart = 0;
      w.visibleEnd = 3000;
    });
    const canvases = [...wf.shadowRoot!.querySelectorAll('canvas')];
    expect(canvases).toHaveLength(3);
    const contexts = canvases.map((canvas) => {
      const ctx = createMockCtx();
      vi.spyOn(canvas, 'getContext').mockReturnValue(ctx as unknown as CanvasRenderingContext2D);
      return ctx;
    });
    const drawn = () =>
      contexts.map((ctx) => {
        const calls = ctx.fillRect.mock.calls.slice();
        ctx.fillRect.mockClear();
        return calls;
      });
    wf.peaks = growingPeaks(count);
    flushRaf();
    const full = drawn();
    for (const ctx of contexts) expect(ctx.clearRect.mock.lastCall).toEqual([0, 0, 1000, 64]);
    wf.updatePeaks(0, count);
    flushRaf();
    expect(full).toEqual(drawn());
    expect(full[0].length).toBeGreaterThan(0);
  });
});
