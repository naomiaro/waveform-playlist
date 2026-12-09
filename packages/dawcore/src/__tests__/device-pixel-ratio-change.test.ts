// #998: the canvas elements follow a change of the device pixel ratio (browser
// zoom, a window moved to another screen). One page-wide subscription to a
// `(resolution: Ndppx)` query, re-made for each new ratio; each element
// re-renders its canvases at the new size and draws them again.
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from 'vitest';

interface FakeQuery {
  media: string;
  listeners: Set<() => void>;
}
let queries: FakeQuery[];
const live = () => queries.filter((q) => q.listeners.size > 0);
/** The live device-pixel-ratio queries (the ruler also follows `(forced-colors: active)`). */
const liveRatio = () => live().filter((q) => q.media.startsWith('(resolution:'));

function setRatio(value: number) {
  vi.stubGlobal('devicePixelRatio', value);
}

/** What the browser does when the ratio changes: notify the live resolution queries. */
function changeRatio(value: number) {
  setRatio(value);
  for (const q of liveRatio()) for (const cb of [...q.listeners]) cb();
}

let rafCallbacks: Array<(time: number) => void>;
function flushRaf() {
  rafCallbacks.splice(0).forEach((cb) => cb(performance.now()));
}

beforeAll(async () => {
  await import('../elements/daw-grid');
  await import('../elements/daw-ruler');
  await import('../elements/daw-waveform');
  await import('../elements/daw-piano-roll');
  await import('../elements/daw-spectrogram');
});

beforeEach(() => {
  queries = [];
  rafCallbacks = [];
  vi.stubGlobal('matchMedia', (media: string) => {
    const q: FakeQuery = { media, listeners: new Set() };
    queries.push(q);
    return {
      media,
      // The ratio query matches; the page is not in forced colours, so the
      // ruler's forced-colours listener never fires here.
      matches: media !== '(forced-colors: active)',
      addEventListener: (_: string, cb: () => void) => q.listeners.add(cb),
      removeEventListener: (_: string, cb: () => void) => q.listeners.delete(cb),
    };
  });
  vi.stubGlobal(
    'requestAnimationFrame',
    vi.fn((cb: (time: number) => void) => {
      rafCallbacks.push(cb);
      return rafCallbacks.length;
    })
  );
  vi.stubGlobal('cancelAnimationFrame', vi.fn());
  setRatio(1);
});

afterEach(() => {
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

async function mount(tag: string, props: Record<string, unknown>) {
  const el = document.createElement(tag) as HTMLElement & {
    updateComplete: Promise<unknown>;
    isUpdatePending: boolean;
  };
  Object.assign(el, props);
  document.body.appendChild(el);
  await el.updateComplete;
  return el;
}

function widths(el: HTMLElement) {
  return Array.from(el.shadowRoot!.querySelectorAll('canvas')).map((c) => c.width);
}

const CASES: Array<[string, Record<string, unknown>]> = [
  [
    'daw-grid',
    {
      scaleMode: 'beats',
      length: 1001,
      height: 100,
      ticksPerPixel: 4,
      meterEntries: [{ tick: 0, numerator: 4, denominator: 4 }],
    },
  ],
  ['daw-ruler', { scaleMode: 'beats', totalWidth: 1001, rulerHeight: 100 }],
  ['daw-waveform', { length: 1001, waveHeight: 100 }],
  ['daw-piano-roll', { length: 1001, waveHeight: 100 }],
  ['daw-spectrogram', { length: 1001, waveHeight: 100 }],
];

describe('the canvas elements follow a change of the device pixel ratio (#998)', () => {
  for (const [tag, props] of CASES) {
    it(`${tag} re-renders its canvases at the new ratio`, async () => {
      const el = await mount(tag, props);
      expect(widths(el)).toEqual([1000, 1]);

      changeRatio(1.5);
      await el.updateComplete;
      expect(widths(el)).toEqual([1500, 2]);
    });
  }

  it('daw-grid in time mode re-renders its canvases at the new ratio', async () => {
    const el = await mount('daw-grid', { length: 1001, height: 100 });
    expect(widths(el)).toEqual([1000, 1]);

    changeRatio(1.5);
    await el.updateComplete;
    expect(widths(el)).toEqual([1500, 2]);
  });

  it('an element that reconnects after a ratio change renders at the new ratio', async () => {
    const el = await mount('daw-grid', CASES[0][1]);
    el.remove(); // nothing listens while it is out of the page

    changeRatio(2);
    document.body.appendChild(el);
    await el.updateComplete;
    expect(widths(el)).toEqual([2000, 2]);
  });

  it('an element that reconnects at the same ratio does not render again', async () => {
    const el = await mount('daw-grid', CASES[0][1]);
    el.remove();
    document.body.appendChild(el); // what a keyed list does when it moves an item
    expect(el.isUpdatePending).toBe(false);
  });

  it('keeps one page-wide subscription, re-made for the new ratio, and none when no element is left', async () => {
    const a = await mount('daw-waveform', { length: 10, waveHeight: 10 });
    const b = await mount('daw-ruler', { scaleMode: 'beats', totalWidth: 10, rulerHeight: 10 });
    expect(liveRatio().map((q) => q.media)).toEqual(['(resolution: 1dppx)']);

    changeRatio(2);
    await a.updateComplete;
    await b.updateComplete;
    expect(liveRatio().map((q) => q.media)).toEqual(['(resolution: 2dppx)']);

    a.remove();
    b.remove();
    expect(live()).toEqual([]);
  });

  it('daw-waveform draws every chunk again after a ratio change (resizing a canvas clears it)', async () => {
    const clears: number[] = [];
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (
      this: HTMLCanvasElement
    ) {
      const index = Number(this.dataset.index);
      return {
        resetTransform() {},
        scale() {},
        save() {},
        restore() {},
        beginPath() {},
        rect() {},
        clip() {},
        fillRect() {},
        clearRect() {
          clears.push(index);
        },
      } as unknown as CanvasRenderingContext2D;
    } as unknown as HTMLCanvasElement['getContext']);

    const el = await mount('daw-waveform', { length: 1001, waveHeight: 100 });
    (el as unknown as { peaks: Int8Array }).peaks = new Int8Array(1001 * 2).fill(50);
    await el.updateComplete;
    flushRaf();
    clears.length = 0;

    changeRatio(1.25);
    await el.updateComplete;
    flushRaf();
    expect([...new Set(clears)].sort()).toEqual([0, 1]);
    vi.restoreAllMocks();
  });
});
