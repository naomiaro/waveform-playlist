import { describe, it, expect, beforeAll, vi, beforeEach, afterEach } from 'vitest';
import type { DawWaveformElement } from '../elements/daw-waveform';

// At the closest zooms each peak is one sample, and a bar from its min to its
// max has no height: the samples are drawn as a line (core's `sampleLine`).

let rafCallbacks: Array<(time: number) => void>;
const flushRaf = () => rafCallbacks.splice(0).forEach((cb) => cb(performance.now()));

type Call = [op: string, ...args: number[]];

function createCtx() {
  const calls: Call[] = [];
  const ctx: Record<string, unknown> = { fillStyle: '', strokeStyle: '', lineWidth: 1 };
  for (const op of ['clearRect', 'fillRect', 'rect', 'moveTo', 'lineTo', 'stroke', 'fill']) {
    ctx[op] = (...args: number[]) => calls.push([op, ...args]);
  }
  for (const op of ['resetTransform', 'save', 'restore', 'clip', 'scale', 'beginPath']) {
    ctx[op] = vi.fn();
  }
  return { ctx, calls };
}

beforeAll(async () => {
  await import('../elements/daw-waveform');
});

let el: DawWaveformElement | null = null;

async function mount(setup: (el: DawWaveformElement) => void) {
  el = document.createElement('daw-waveform') as DawWaveformElement;
  el.waveHeight = 80;
  el.visibleStart = 0;
  el.visibleEnd = 3000;
  setup(el);
  document.body.appendChild(el);
  await el.updateComplete;
  const drawn = [...el.shadowRoot!.querySelectorAll('canvas')].map((canvas) => {
    const made = createCtx();
    vi.spyOn(canvas, 'getContext').mockReturnValue(made.ctx as unknown as CanvasRenderingContext2D);
    return made;
  });
  flushRaf();
  return { wf: el, drawn, clear: () => drawn.forEach((d) => d.calls.splice(0)) };
}

beforeEach(() => {
  rafCallbacks = [];
  vi.stubGlobal('requestAnimationFrame', (cb: (time: number) => void) => rafCallbacks.push(cb));
  vi.stubGlobal('cancelAnimationFrame', vi.fn());
  vi.stubGlobal('devicePixelRatio', 1);
});

afterEach(() => {
  el?.remove();
  el = null;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const pairs = (...levels: number[]) =>
  new Int16Array(levels.flatMap((l) => [l * 32768, l * 32768]));

const points = (d: { calls: Call[] }) =>
  d.calls.filter(([op]) => op === 'moveTo' || op === 'lineTo').map(([, x, y]) => [x, y]);
const last = <T>(items: T[]): T => items[items.length - 1];
const ops = (d: { calls: Call[] }, name: string) => d.calls.filter(([op]) => op === name);

describe('<daw-waveform> at the closest zooms', () => {
  it('strokes a line through the samples, whatever the bars are', async () => {
    const { drawn } = await mount((w) => {
      w.length = 4;
      w.peaks = pairs(0, 0.5, -0.5, 0);
      w.lineSamplesPerPixel = 1;
      w.barWidth = 3;
      w.barGap = 1;
      w.roundedBars = true;
    });
    expect(points(drawn[0])).toEqual([
      [0, 40],
      [1, 20],
      [2, 60],
      [3, 40],
      [4, 40],
    ]);
    expect(ops(drawn[0], 'stroke')).toHaveLength(1);
    expect(ops(drawn[0], 'fillRect')).toEqual([]);
    expect(ops(drawn[0], 'fill')).toEqual([]);
  });

  it('applies the gain', async () => {
    const { drawn } = await mount((w) => {
      w.length = 2;
      w.peaks = pairs(0, 0.5);
      w.lineSamplesPerPixel = 1;
      w.gain = 0.5;
    });
    expect(points(drawn[0])[1]).toEqual([1, 30]);
  });

  it('goes over the edge of a canvas from both sides', async () => {
    const { drawn } = await mount((w) => {
      w.length = 2000;
      w.peaks = new Int16Array(4000 * 2);
      w.lineSamplesPerPixel = 2;
    });
    expect(drawn).toHaveLength(2);
    const xs = drawn.map((d) => points(d).map(([x]) => x));
    expect(Math.max(...xs[0])).toBeGreaterThan(1002);
    expect(Math.min(...xs[1])).toBeLessThan(-2);
    expect(Math.max(...xs[1])).toBe(1000);
  });

  it('draws again when only the zoom of the line changes', async () => {
    const { wf, drawn, clear } = await mount((w) => {
      w.length = 4;
      w.peaks = pairs(0, 0, 0, 0);
      w.lineSamplesPerPixel = 1;
    });
    clear();
    wf.lineSamplesPerPixel = 2;
    await wf.updateComplete;
    flushRaf();
    expect(last(points(drawn[0]))).toEqual([2, 40]);
  });

  it('redraws new samples of a take where they are, with the ones beside them', async () => {
    const { wf, drawn, clear } = await mount((w) => {
      w.length = 1500;
      w.peaks = new Int16Array(3000 * 2);
      w.lineSamplesPerPixel = 2;
    });
    clear();
    wf.setPeaksQuiet(new Int16Array(3000 * 2));
    wf.updatePeaks(2400, 2410);
    flushRaf();
    // Samples 2400 to 2409 are at 1200 to 1204.5: on the second canvas alone.
    expect(drawn[0].calls).toEqual([]);
    const [[, left, , width]] = ops(drawn[1], 'clearRect');
    expect(left).toBeLessThan(199);
    expect(left).toBeGreaterThan(190);
    expect(left + width).toBeGreaterThan(206);
    expect(left + width).toBeLessThan(215);
    const xs = points(drawn[1]).map(([x]) => x);
    expect(xs[0]).toBeLessThan(left - 1);
    expect(last(xs)).toBeGreaterThan(left + width + 1);
    expect(xs.length).toBeLessThan(60);
  });

  it('redraws both canvases for a sample at their edge', async () => {
    const { wf, drawn, clear } = await mount((w) => {
      w.length = 1500;
      w.peaks = new Int16Array(1500 * 2);
      w.lineSamplesPerPixel = 1;
    });
    clear();
    wf.updatePeaks(1000, 1001);
    flushRaf();
    expect(ops(drawn[0], 'stroke')).toHaveLength(1);
    expect(ops(drawn[1], 'stroke')).toHaveLength(1);
  });

  it('draws a canvas scrolled into view, whose samples are not at its pixels', async () => {
    const { wf } = await mount((w) => {
      w.length = 3000;
      w.peaks = new Int16Array(6000 * 2);
      w.lineSamplesPerPixel = 2;
      w.visibleEnd = 900;
    });
    wf.visibleStart = 2000;
    wf.visibleEnd = 3000;
    await wf.updateComplete;
    const shown = wf.shadowRoot!.querySelector<HTMLCanvasElement>('canvas[data-index="2"]')!;
    const made = createCtx();
    vi.spyOn(shown, 'getContext').mockReturnValue(made.ctx as unknown as CanvasRenderingContext2D);
    flushRaf();
    expect(ops(made, 'clearRect')).toEqual([['clearRect', 0, 0, 1000, expect.any(Number)]]);
    const xs = points(made).map(([x]) => x);
    expect(xs[0]).toBeLessThan(0);
    expect(last(xs)).toBe(1000);
  });

  it('draws each segment by its own zoom, and the line of two meets', async () => {
    const data = pairs(...Array.from({ length: 20 }, (_, i) => (i % 5) / 10));
    const { wf, drawn } = await mount((w) => {
      w.length = 14;
      w.peaks = data;
      w.gain = 0.5;
      w.lineSamplesPerPixel = 1;
      w.segments = [
        { peakStart: 0, peakEnd: 4, pixelStart: 0, pixelEnd: 4 },
        { peakStart: 4, peakEnd: 8, pixelStart: 4, pixelEnd: 12 },
        { peakStart: 8, peakEnd: 20, pixelStart: 12, pixelEnd: 14 },
      ];
    });
    const starts = drawn[0].calls.flatMap(([op], i) => (op === 'moveTo' ? [i] : []));
    expect(starts).toHaveLength(2);
    // Half of the second sample's level, 0.1.
    expect(points(drawn[0])[1]).toEqual([1, expect.closeTo((wf.waveHeight / 2) * 0.95, 1)]);
    // The first segment ends on the point where the second starts.
    expect(drawn[0].calls[starts[1] - 1].slice(1)).toEqual(drawn[0].calls[starts[1]].slice(1));
    expect(last(points(drawn[0]))[0]).toBe(12);
    // 6 samples per pixel: bars.
    expect(ops(drawn[0], 'fillRect').map(([, x]) => x)).toEqual([12, 13]);
  });

  it('draws bars without it', async () => {
    const { drawn } = await mount((w) => {
      w.length = 4;
      w.peaks = pairs(0, 0.5, -0.5, 0);
    });
    expect(ops(drawn[0], 'stroke')).toEqual([]);
    expect(ops(drawn[0], 'fillRect')).toHaveLength(4);
  });
});
