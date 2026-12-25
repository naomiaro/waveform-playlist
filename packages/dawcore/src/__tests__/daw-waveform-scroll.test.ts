// A scroll of <daw-editor> sets the same peaks again at each step. Only the
// chunks that come into view are drawn, and each stays on its own canvas.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DawWaveformElement } from '../elements/daw-waveform';

let frames: FrameRequestCallback[];
let drawn: number[];

beforeAll(async () => {
  await import('../elements/daw-waveform');
});

beforeEach(() => {
  frames = [];
  drawn = [];
  vi.stubGlobal('requestAnimationFrame', (run: FrameRequestCallback) => frames.push(run));
  vi.stubGlobal('cancelAnimationFrame', () => {});
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (
    this: HTMLCanvasElement
  ) {
    const noop = () => {};
    const names = 'resetTransform save restore clip rect beginPath scale fillRect moveTo lineTo';
    return {
      ...Object.fromEntries([...names.split(' '), 'stroke', 'fill'].map((name) => [name, noop])),
      clearRect: () => drawn.push(Number(this.dataset.index)),
    } as never;
  });
});

afterEach(() => {
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const peaks = new Int16Array(12000 * 2).fill(100);

/** The chunks drawn by a change and the frame after it. */
async function chunksDrawn(el: DawWaveformElement, change: Partial<DawWaveformElement>) {
  drawn = [];
  Object.assign(el, change);
  await el.updateComplete;
  frames.splice(0).forEach((run) => run(0));
  return [...drawn].sort((a, b) => a - b);
}

/** A waveform of 12 chunks with the first three in view, drawn. */
async function mounted(more: Partial<DawWaveformElement> = {}) {
  const el = document.createElement('daw-waveform');
  document.body.append(el);
  const view = { visibleStart: 0, visibleEnd: 2500 };
  expect(await chunksDrawn(el, { length: 12000, peaks, ...view, ...more })).toEqual([0, 1, 2]);
  return el;
}

const canvasOf = (el: DawWaveformElement, chunk: number) =>
  el.shadowRoot!.querySelector(`canvas[data-index="${chunk}"]`);

describe('<daw-waveform> when the editor renders again', () => {
  it.each([
    ['bars', {}],
    ['a line', { lineSamplesPerPixel: 1 }],
  ])('draws only the chunks that come into view (%s)', async (_, more) => {
    const el = await mounted(more);
    expect(await chunksDrawn(el, { peaks })).toEqual([]);
    expect(await chunksDrawn(el, { peaks, visibleStart: 200, visibleEnd: 2700 })).toEqual([]);

    const second = canvasOf(el, 1);
    const next = await chunksDrawn(el, { peaks, visibleStart: 1500, visibleEnd: 3900 });
    expect(next).toEqual([3]);
    // Changed peaks after it are drawn where they are, and nowhere else.
    el.updatePeaks(2100, 2110);
    expect(await chunksDrawn(el, {})).toEqual([2]);
    // Its content is still that of the chunk.
    expect(canvasOf(el, 1)).toBe(second);
  });

  it('draws a chunk again that was scrolled out of view and back', async () => {
    const el = await mounted();
    // Out of view with nothing new to draw, and back.
    expect(await chunksDrawn(el, { peaks, visibleStart: 1500, visibleEnd: 2500 })).toEqual([]);
    expect(canvasOf(el, 0)).toBeNull();
    expect(await chunksDrawn(el, { peaks, visibleStart: 0 })).toEqual([0]);
  });

  it('draws all of them for another array, and for another colour of the page', async () => {
    const el = await mounted();
    expect(await chunksDrawn(el, { peaks: peaks.slice() })).toEqual([0, 1, 2]);
    el.style.setProperty('--daw-wave-color', 'rgb(1, 2, 3)');
    expect(await chunksDrawn(el, { peaks: el.peaks })).toEqual([0, 1, 2]);
    expect(await chunksDrawn(el, { peaks: el.peaks })).toEqual([]);
  });

  it('draws a new chunk of peaks stretched over segments, which are fewer than the pixels', async () => {
    const segments = [{ peakStart: 0, peakEnd: 1200, pixelStart: 0, pixelEnd: 12000 }];
    const few = peaks.slice(0, 2400);
    const el = await mounted({ segments, peaks: few });
    expect(await chunksDrawn(el, { peaks: few })).toEqual([]);
    expect(await chunksDrawn(el, { visibleStart: 1500, visibleEnd: 3900 })).toEqual([3]);
    const inView = [1, 2, 3];
    el.updatePeaks(20, 30);
    expect(await chunksDrawn(el, {})).toEqual(inView);
    const next = await chunksDrawn(el, { peaks: few, visibleStart: 4000, visibleEnd: 6500 });
    expect(next).toEqual([4, 5, 6]);
  });
});
