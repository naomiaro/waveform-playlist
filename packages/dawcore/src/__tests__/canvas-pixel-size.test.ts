// #998: the elements draw at the exact device pixel ratio (1.25 at a 125 %
// display scale), and a canvas's size in device pixels is a whole number. A
// fractional width is truncated by the browser (1001 × 1.5 = 1501.5 became
// 1501), so each element rounds the product, and the drawing takes its CSS
// size from the layout, not from `canvas.width / ratio`.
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
// At 1.5: 1000 → 1500, 1 → 1.5 → 2, 101 → 151.5 → 152.
const EXPECTED = [
  ['1500', '152'],
  ['2', '152'],
];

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

describe('canvas sizes in device pixels are whole numbers (#998)', () => {
  it('daw-grid', async () => {
    const el = await mount('daw-grid', {
      length: 1001,
      height: 101,
      ticksPerPixel: 4,
      meterEntries: [{ tick: 0, numerator: 4, denominator: 4 }],
    });
    expect(sizes(el)).toEqual(EXPECTED);
  });

  it('daw-ruler', async () => {
    const el = await mount('daw-ruler', {
      scaleMode: 'beats',
      totalWidth: 1001,
      rulerHeight: 101,
    });
    expect(sizes(el)).toEqual(EXPECTED);
  });

  it('daw-waveform', async () => {
    const el = await mount('daw-waveform', { length: 1001, waveHeight: 101 });
    expect(sizes(el)).toEqual(EXPECTED);
  });

  it('daw-piano-roll', async () => {
    const el = await mount('daw-piano-roll', { length: 1001, waveHeight: 101 });
    expect(sizes(el)).toEqual(EXPECTED);
  });

  it('daw-spectrogram', async () => {
    const el = await mount('daw-spectrogram', { length: 1001, waveHeight: 101 });
    const canvases = Array.from(el.shadowRoot!.querySelectorAll('canvas'));
    expect(canvases.map((c) => [c.width, c.height])).toEqual([
      [1500, 152],
      [2, 152],
    ]);
  });

  it('daw-piano-roll draws the notes of its CSS width, not of a rounded-up canvas', async () => {
    const roundRects: number[] = [];
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (
      this: HTMLCanvasElement
    ) {
      const index = Number(this.dataset.index);
      return {
        clearRect() {},
        resetTransform() {},
        scale() {},
        beginPath() {},
        fill() {},
        roundRect() {
          roundRects.push(index);
        },
      } as unknown as CanvasRenderingContext2D;
    } as unknown as HTMLCanvasElement['getContext']);

    // 1 px = 1024 / 48000 s. A note starting at pixel 1001.2 is past the clip's
    // 1001 px: the last chunk (1000..1001) must not draw it. Rounded up to 2
    // device px at 1.5, `canvas.width / ratio` would reach pixel 1001.33.
    const secondsPerPixel = 1024 / 48000;
    await mount('daw-piano-roll', {
      length: 1001,
      waveHeight: 101,
      midiNotes: [
        { midi: 60, name: 'C4', time: 1001.2 * secondsPerPixel, duration: 0.01, velocity: 1 },
      ],
    });
    flushRaf();
    expect(roundRects).toEqual([]);
  });
});
