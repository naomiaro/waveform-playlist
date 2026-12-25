// What <daw-waveform>'s canvases show after its view and its peaks changed, in
// one frame or in several: what a fresh element shows (#1262). Lit reuses the
// canvases by position, so one can come to show another chunk, or be new for a
// chunk that was drawn on one that is gone.
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from 'vitest';
import { MAX_CANVAS_WIDTH } from '@waveform-playlist/core';
import type { DawWaveformElement } from '../elements/daw-waveform';

const LENGTH = 4.5 * MAX_CANVAS_WIDTH;

let frames: Map<number, () => void>;
/** The bars on each canvas: their heights by their left pixel. */
let shown: WeakMap<HTMLCanvasElement, Map<number, number>>;

const barsOn = (canvas: HTMLCanvasElement) => {
  if (!shown.has(canvas)) shown.set(canvas, new Map());
  return shown.get(canvas)!;
};

/** A context that keeps the bars, and loses them to a clear, as a canvas does. */
function contextOf(canvas: HTMLCanvasElement) {
  const bars = barsOn(canvas);
  const nothing = () => {};
  let clip = [0, Infinity];
  return {
    resetTransform: nothing,
    scale: nothing,
    save: nothing,
    beginPath: nothing,
    clip: nothing,
    fill: nothing,
    restore: () => (clip = [0, Infinity]),
    rect: (x: number, _y: number, width: number) => (clip = [x, x + width]),
    clearRect: (left: number, _y: number, width: number) => {
      for (const x of [...bars.keys()]) if (x >= left && x < left + width) bars.delete(x);
    },
    fillRect: (x: number, _y: number, width: number, height: number) => {
      for (let i = Math.max(x, clip[0]); i < Math.min(x + width, clip[1]); i++) bars.set(i, height);
    },
  };
}

beforeAll(async () => {
  await import('../elements/daw-waveform');
});

beforeEach(() => {
  frames = new Map();
  shown = new WeakMap();
  let id = 0;
  vi.stubGlobal('requestAnimationFrame', (cb: () => void) => {
    frames.set(++id, cb);
    return id;
  });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => frames.delete(id));
  vi.stubGlobal('devicePixelRatio', 1);
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (
    this: HTMLCanvasElement
  ) {
    return contextOf(this) as unknown as CanvasRenderingContext2D;
  } as never);
  // Setting a canvas's size clears it.
  const setAttribute = HTMLCanvasElement.prototype.setAttribute;
  vi.spyOn(HTMLCanvasElement.prototype, 'setAttribute').mockImplementation(function (
    this: HTMLCanvasElement,
    name: string,
    value: string
  ) {
    if (name === 'width' || name === 'height') barsOn(this).clear();
    setAttribute.call(this, name, value);
  });
});

afterEach(() => {
  document.body.innerHTML = '';
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/** Peaks whose size tells the pixel they are of. */
function peaksOf(count: number, base = 1): Int16Array {
  const peaks = new Int16Array(count * 2);
  for (let i = 0; i < count; i++) {
    peaks[2 * i] = -(base + i);
    peaks[2 * i + 1] = base + i;
  }
  return peaks;
}

const frame = () => {
  const due = [...frames.values()];
  frames.clear();
  due.forEach((cb) => cb());
};

type Setup = Partial<DawWaveformElement>;

async function mount(setup: Setup = {}): Promise<DawWaveformElement> {
  const el = document.createElement('daw-waveform') as DawWaveformElement;
  Object.assign(el, { barWidth: 1, barGap: 0, length: LENGTH, ...view(0, 1.5) });
  Object.assign(el, { peaks: peaksOf(LENGTH) }, setup);
  document.body.append(el);
  await el.updateComplete;
  frame();
  return el;
}

/** The view, in chunks. */
const view = (start: number, end: number) => ({
  visibleStart: start * MAX_CANVAS_WIDTH,
  visibleEnd: end * MAX_CANVAS_WIDTH,
});

/** Every canvas by the chunk it is of: how many bars, and the first and the last. */
const canvases = (el: DawWaveformElement) =>
  [...el.shadowRoot!.querySelectorAll('canvas')].map((canvas) => {
    const bars = [...barsOn(canvas)].sort(([a], [b]) => a - b);
    return [canvas.dataset.index, bars.length, bars[0], bars[bars.length - 1]];
  });

/** It shows what an element made now, with the same properties, shows. */
async function expectAsFresh(el: DawWaveformElement): Promise<void> {
  await el.updateComplete;
  frame();
  const { barWidth, barGap, length, visibleStart, visibleEnd, peaks } = el;
  const fresh = await mount({ barWidth, barGap, length, visibleStart, visibleEnd, peaks });
  expect(canvases(el)).toEqual(canvases(fresh));
}

describe('<daw-waveform>: its canvases after a change', () => {
  it('a chunk that stays in view is drawn again on the canvas it moved to', async () => {
    const el = await mount();
    expect(canvases(el).map(([index]) => index)).toEqual(['0', '1']);
    Object.assign(el, view(1.2, 2.5));
    await expectAsFresh(el);
  });

  it('a chunk out of view and back within a frame is drawn on its new canvas', async () => {
    const el = await mount();
    Object.assign(el, view(3.2, 3.5));
    await el.updateComplete;
    Object.assign(el, view(0, 1.5));
    await expectAsFresh(el);
  });

  it('a chunk shown for the first time in a frame that also changes a few peaks is drawn whole', async () => {
    const el = await mount();
    Object.assign(el, view(2.2, 3.5));
    await el.updateComplete;
    el.updatePeaks(2010, 2020);
    await expectAsFresh(el);
  });

  it('a bar that reaches into a new chunk is drawn on it', async () => {
    const el = await mount({ barWidth: 3 });
    Object.assign(el, view(1.2, 2.5));
    await expectAsFresh(el);
  });

  it('scrolled out of the page and put back, it is drawn', async () => {
    const el = await mount();
    el.remove();
    Object.assign(el, view(3.2, 4.5));
    await el.updateComplete;
    Object.assign(el, view(0, 1.5));
    await el.updateComplete;
    document.body.prepend(el);
    await expectAsFresh(el);
  });

  it.each([
    ['fewer', LENGTH / 3],
    ['no', 0],
  ])('%s peaks at the same length leave none of the old ones', async (_name, count) => {
    const el = await mount({ ...view(1, 2) });
    el.peaks = peaksOf(count, 7);
    await expectAsFresh(el);
  });

  it('a change of a few peaks draws only those', async () => {
    const el = await mount();
    const fill = vi.fn();
    vi.mocked(HTMLCanvasElement.prototype.getContext).mockImplementation(function (
      this: HTMLCanvasElement
    ) {
      return { ...contextOf(this), fillRect: fill } as never;
    } as never);
    el.updatePeaks(10, 20);
    frame();
    expect(fill.mock.calls.map(([x]) => x)).toEqual(Array.from({ length: 10 }, (_, i) => 10 + i));
    fill.mockClear();
    Object.assign(el, view(0, 1.6)); // the same chunks
    await el.updateComplete;
    frame();
    expect(fill).not.toHaveBeenCalled();
  });
});
