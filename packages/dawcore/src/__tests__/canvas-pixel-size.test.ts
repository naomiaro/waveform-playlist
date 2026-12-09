// #998: the elements draw at the exact device pixel ratio (1.25 at a 125 %
// display scale), and a canvas's size in device pixels is a whole number. A
// fractional size is truncated by the browser (the last 1 px chunk of a clip is
// 1.25 device pixels at 1.25; a 101 px height is 126.25), so each element
// rounds the product. The drawing takes its CSS size from the layout, not from
// `canvas.width / ratio`, and is scaled to fill the rounded bitmap.
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from 'vitest';

beforeAll(async () => {
  await import('../elements/daw-grid');
  await import('../elements/daw-ruler');
  await import('../elements/daw-waveform');
  await import('../elements/daw-piano-roll');
  await import('../elements/daw-spectrogram');
});

let rafCallbacks: Array<(time: number) => void>;
function flushRaf() {
  rafCallbacks.splice(0).forEach((cb) => cb(performance.now()));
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
  vi.stubGlobal('devicePixelRatio', 1.5);
});

afterEach(() => {
  document.body.replaceChildren();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

// 1001 px: a 1000 px chunk and a 1 px chunk. 101 px high.
// At 1.25: 1 → 1.25 → 1, 101 → 126.25 → 126 (rounding up would give 2 and 127).
// At 1.5: 1 → 1.5 → 2, 101 → 151.5 → 152 (truncation would give 1 and 151).
const EXPECTED: Record<string, string[][]> = {
  '1.25': [
    ['1250', '126'],
    ['1', '126'],
  ],
  '1.5': [
    ['1500', '152'],
    ['2', '152'],
  ],
};

async function mount(tag: string, props: Record<string, unknown>) {
  const el = document.createElement(tag) as HTMLElement & { updateComplete: Promise<unknown> };
  Object.assign(el, props);
  document.body.appendChild(el);
  await el.updateComplete;
  return el;
}

/** The width and height as written, so a fraction is not hidden by parsing. */
function sizes(el: HTMLElement) {
  return Array.from(el.shadowRoot!.querySelectorAll('canvas')).map((c) => [
    c.getAttribute('width'),
    c.getAttribute('height'),
  ]);
}

const GRID = {
  scaleMode: 'beats',
  length: 1001,
  height: 101,
  ticksPerPixel: 4,
  meterEntries: [{ tick: 0, numerator: 4, denominator: 4 }],
};
const GRID_TIME = { length: 1001, height: 101, samplesPerPixel: 1024, sampleRate: 48000 };
const RULER = { scaleMode: 'beats', totalWidth: 1001, rulerHeight: 101 };
const WAVE = { length: 1001, waveHeight: 101 };

interface ContextLog {
  scales: Map<number, Array<[number, number]>>;
  clears: Array<{ index: number; args: number[] }>;
  fillRects: Array<{ index: number; x: number }>;
  roundRects: number[];
  /** `save` calls minus `restore` calls, over every context. */
  saveDepth: number;
}

/** A recording 2D context per canvas, keyed by the canvas's data-index. */
function recordContexts(): ContextLog {
  const log: ContextLog = {
    scales: new Map(),
    clears: [],
    fillRects: [],
    roundRects: [],
    saveDepth: 0,
  };
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (
    this: HTMLCanvasElement
  ) {
    const index = Number(this.dataset.index);
    return {
      resetTransform() {},
      save() {
        log.saveDepth++;
      },
      restore() {
        log.saveDepth--;
      },
      beginPath() {},
      rect() {},
      clip() {},
      fill() {},
      stroke() {},
      moveTo() {},
      lineTo() {},
      setLineDash() {},
      scale(x: number, y: number) {
        const list = log.scales.get(index) ?? [];
        list.push([x, y]);
        log.scales.set(index, list);
      },
      clearRect(...args: number[]) {
        log.clears.push({ index, args });
      },
      fillRect(x: number) {
        log.fillRects.push({ index, x });
      },
      roundRect() {
        log.roundRects.push(index);
      },
    } as unknown as CanvasRenderingContext2D;
  } as unknown as HTMLCanvasElement['getContext']);
  return log;
}

describe('canvas sizes in device pixels are whole numbers (#998)', () => {
  for (const ratio of [1.25, 1.5]) {
    describe(`at ${ratio}`, () => {
      beforeEach(() => {
        vi.stubGlobal('devicePixelRatio', ratio);
      });

      it('daw-grid', async () => {
        expect(sizes(await mount('daw-grid', GRID))).toEqual(EXPECTED[ratio]);
      });

      it('daw-grid in time mode', async () => {
        expect(sizes(await mount('daw-grid', GRID_TIME))).toEqual(EXPECTED[ratio]);
      });

      it('daw-ruler', async () => {
        expect(sizes(await mount('daw-ruler', RULER))).toEqual(EXPECTED[ratio]);
      });

      it('daw-waveform', async () => {
        expect(sizes(await mount('daw-waveform', WAVE))).toEqual(EXPECTED[ratio]);
      });

      it('daw-piano-roll', async () => {
        expect(sizes(await mount('daw-piano-roll', WAVE))).toEqual(EXPECTED[ratio]);
      });

      it('daw-spectrogram', async () => {
        const el = await mount('daw-spectrogram', WAVE);
        const canvases = Array.from(el.shadowRoot!.querySelectorAll('canvas'));
        expect(canvases.map((c) => [String(c.width), String(c.height)])).toEqual(EXPECTED[ratio]);
      });
    });
  }

  it('daw-piano-roll draws the notes of its CSS width, not of a rounded-up canvas', async () => {
    const log = recordContexts();
    // 1 px = 1024 / 48000 s. A note starting at pixel 1001.2 is past the clip's
    // 1001 px: the last chunk (1000..1001) must not draw it. Rounded up to 2
    // device px at 1.5, `canvas.width / ratio` would reach pixel 1001.33.
    const secondsPerPixel = 1024 / 48000;
    await mount('daw-piano-roll', {
      ...WAVE,
      midiNotes: [
        { midi: 60, name: 'C4', time: 1001.2 * secondsPerPixel, duration: 0.01, velocity: 1 },
      ],
    });
    flushRaf();
    expect(log.roundRects).toEqual([]);
  });
});

describe('a drawing fills the rounded bitmap (#998)', () => {
  // At 1.5 the 1 px chunk is 2 device px wide and the 101 px height 152: the
  // drawing is scaled by 2 and 152 / 101, not by 1.5, or its last column and
  // row are half drawn.
  const LAST: [number, number] = [2, 152 / 101];

  it('daw-grid', async () => {
    const log = recordContexts();
    await mount('daw-grid', GRID);
    expect(log.scales.get(1)?.[0]).toEqual(LAST);
  });

  it('daw-grid in time mode', async () => {
    const log = recordContexts();
    await mount('daw-grid', GRID_TIME);
    expect(log.scales.get(1)?.[0]).toEqual(LAST);
  });

  it('daw-ruler', async () => {
    const log = recordContexts();
    await mount('daw-ruler', RULER);
    expect(log.scales.get(1)?.[0]).toEqual(LAST);
  });

  it('daw-piano-roll', async () => {
    const log = recordContexts();
    await mount('daw-piano-roll', {
      ...WAVE,
      midiNotes: [{ midi: 60, name: 'C4', time: 0, duration: 1, velocity: 1 }],
    });
    flushRaf();
    expect(log.scales.get(1)?.[0]).toEqual(LAST);
  });

  it('daw-waveform', async () => {
    const log = recordContexts();
    const el = await mount('daw-waveform', WAVE);
    (el as unknown as { peaks: Int8Array }).peaks = new Int8Array(1001 * 2).fill(50);
    await el.updateComplete;
    flushRaf();
    expect(log.scales.get(1)?.[0]).toEqual(LAST);
  });
});

describe('daw-waveform: an incremental redraw rebuilds whole device pixels (#998)', () => {
  it('clears whole pixels and draws again every bar that reaches into them', async () => {
    vi.stubGlobal('devicePixelRatio', 1.25);
    const log = recordContexts();
    const el = (await mount('daw-waveform', { length: 100, waveHeight: 10 })) as unknown as {
      peaks: Int8Array;
      updatePeaks(start: number, end: number): void;
      updateComplete: Promise<unknown>;
    };
    el.peaks = new Int8Array(100 * 2).fill(50);
    await el.updateComplete;
    flushRaf();
    log.clears.length = 0;
    log.fillRects.length = 0;

    // Bars 50..56 change. At 1.25 bar 50 starts at device px 62.5, inside a
    // pixel: the region widens to px 62 (CSS 49.6), which bar 49 reaches into.
    el.updatePeaks(50, 57);
    flushRaf();

    expect(log.clears.map((c) => c.args)).toEqual([[62, 0, 72 - 62, 13]]);
    // Bars are drawn at local CSS x, scaled by 125 / 100.
    expect(log.fillRects.map((r) => r.x)).toEqual([49, 50, 51, 52, 53, 54, 55, 56, 57]);
    // Each region's clip is undone: a clip left in place would narrow every
    // later redraw to its intersection with this one, and empty it.
    expect(log.saveDepth).toBe(0);
  });
});
