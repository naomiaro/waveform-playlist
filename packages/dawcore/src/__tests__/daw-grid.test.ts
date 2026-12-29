import { describe, it, expect, beforeAll, afterEach, vi } from 'vitest';
import { computeTimeTicks, FORCED_SYSTEM_COLORS } from '@waveform-playlist/core';
import type { DawGridElement } from '../elements/daw-grid';
import { labelCharWidth } from '../utils/ruler-label-width';
import { getCachedMusicalTicks } from '../utils/musical-tick-cache';
import { drawnSong } from './helpers/even-bars';

let DawGrid: typeof DawGridElement;
beforeAll(async () => {
  DawGrid = (await import('../elements/daw-grid')).DawGridElement;
});

async function mountGrid(props: Partial<DawGridElement>): Promise<DawGridElement> {
  const el = document.createElement('daw-grid') as DawGridElement;
  Object.assign(el, { height: 100, ...props });
  document.body.appendChild(el);
  await el.updateComplete;
  return el;
}

const chunksOf = (el: DawGridElement) => [
  ...el.shadowRoot!.querySelectorAll<HTMLElement>('.chunk'),
];
const px = (el: HTMLElement, prop: 'left' | 'width') => parseFloat(el.style[prop]);

/** Every line as `[timeline pixel, 'major' | 'minor']`, in DOM order. */
function lines(el: DawGridElement): Array<[number, string]> {
  return chunksOf(el).flatMap((chunk) =>
    [...chunk.querySelectorAll<HTMLElement>('.line')].map((line): [number, string] => [
      px(chunk, 'left') + px(line, 'left'),
      line.classList.contains('major') ? 'major' : 'minor',
    ])
  );
}

/** Every stripe as `[chunk index, chunk-local start, width]`, in DOM order. */
function stripes(el: DawGridElement): Array<[number, number, number]> {
  return chunksOf(el).flatMap((chunk) =>
    [...chunk.querySelectorAll<HTMLElement>('.stripe')].map((s): [number, number, number] => [
      Number(chunk.dataset.index),
      px(s, 'left'),
      px(s, 'width'),
    ])
  );
}

const kindOf = (type: string) => (type === 'major' ? 'major' : 'minor');

/** The element's styles as one line of text. */
const styleText = () => String(DawGrid.styles).replace(/\s+/g, ' ');

/** 960 ticks a beat at 9.6 ticks per pixel: 100 px a quarter-note beat. */
const AT_100_PX = {
  scaleMode: 'beats' as const,
  ...drawnSong({ ticksPerPixel: 9.6 }),
  length: 1000,
  visibleStart: 0,
  visibleEnd: 1000,
};

afterEach(() => {
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

describe('DawGridElement', () => {
  it('is defined as a custom element', () => {
    expect(customElements.get('daw-grid')).toBeDefined();
  });

  it('creates shadow root', () => {
    const el = document.createElement('daw-grid');
    document.body.appendChild(el);
    expect(el.shadowRoot).toBeTruthy();
    document.body.removeChild(el);
  });

  it('renders chunks of lines when length > 0', async () => {
    const el = await mountGrid({
      scaleMode: 'beats',
      length: 2000,
      ...drawnSong({ ticksPerPixel: 4 }),
    });
    expect(chunksOf(el).length).toBeGreaterThan(0);
    expect(lines(el).length).toBeGreaterThan(0);
  });

  it('renders no chunks when length is 0', async () => {
    const el = await mountGrid({ length: 0 });
    expect(chunksOf(el)).toHaveLength(0);
  });

  it('has expected default property values', () => {
    const el = document.createElement('daw-grid');
    expect(el.axis).toMatchObject({
      timebase: 'seconds',
      samplesPerPixel: 1024,
      sampleRate: 48000,
    });
    expect(el.musicalTime).toEqual({ tempos: [], meters: [] });
    expect(el.visibleStart).toBe(0);
    expect(el.visibleEnd).toBe(window.innerWidth * 2.5);
    expect(el.length).toBe(0);
    expect(el.height).toBe(200);
  });

  it('renders 2 chunks for 1500px content, the last ending at the width', async () => {
    const el = await mountGrid({
      scaleMode: 'beats',
      length: 1500,
      ...drawnSong({ ticksPerPixel: 4 }),
    });
    const chunks = chunksOf(el);
    expect(chunks).toHaveLength(2);
    expect([px(chunks[1], 'left'), px(chunks[1], 'width')]).toEqual([1000, 500]);
    expect(lines(el).every(([p]) => p < 1500)).toBe(true);
  });

  it('respects visibleStart/visibleEnd for virtual scrolling', async () => {
    const el = await mountGrid({
      scaleMode: 'beats',
      length: 5000,
      ...drawnSong({ ticksPerPixel: 4 }),
      visibleStart: 1000,
      visibleEnd: 2000,
    });
    const chunks = chunksOf(el);
    expect(chunks).toHaveLength(1);
    expect(chunks[0].dataset.index).toBe('1');
    expect(px(chunks[0], 'left')).toBe(1000);
  });

  it('is hidden from assistive technology and lets the pointer through', async () => {
    const el = await mountGrid(AT_100_PX);
    expect(el.shadowRoot!.querySelector('.container')!.getAttribute('aria-hidden')).toBe('true');
    expect(styleText()).toMatch(/:host \{[^}]*pointer-events: none/);
  });
});

describe('<daw-grid> time mode', () => {
  const TIME = {
    ...drawnSong({ timebase: 'seconds', samplesPerPixel: 1000 }),
    length: 2000,
    visibleStart: 0,
    visibleEnd: 1000,
  };
  const timeTicks = (width: number, startPixel: number, endPixel: number) =>
    computeTimeTicks({
      samplesPerPixel: 1000,
      sampleRate: 48000,
      width,
      startPixel,
      endPixel,
      labelCharWidth: labelCharWidth(),
    });

  it('over even bars draws the seconds where the song has them', async () => {
    // 60 px to a beat: a second is 120 px at 120 bpm and 80 px from beat 8 (4 s, 480 px).
    const tempos = [
      { beat: 0, bpm: 120 },
      { beat: 8, bpm: 80 },
    ];
    const el = await mountGrid({ ...TIME, ...drawnSong({ tempos, ticksPerPixel: 16 }) });
    const at = lines(el).map(([pixel]) => pixel);
    for (const pixel of [120, 480, 560, 640]) expect(at).toContain(pixel);
  });

  it('defaults to time mode', () => {
    expect(document.createElement('daw-grid').scaleMode).toBe('temporal');
  });

  it("draws a line at every one of the ruler's computeTimeTicks pixels, and no stripes", async () => {
    const el = await mountGrid(TIME);
    const expected = timeTicks(2000, 0, 1000);
    expect(expected.some((t) => t.type === 'major')).toBe(true);
    expect(expected.some((t) => t.type !== 'major')).toBe(true);
    expect(lines(el)).toEqual(expected.map((t) => [t.pixel, kindOf(t.type)]));
    expect(stripes(el)).toEqual([]);
  });

  it('draws the visible chunk only, in time mode', async () => {
    const el = await mountGrid({ ...TIME, length: 2500, visibleStart: 1000, visibleEnd: 2000 });
    const expected = timeTicks(2500, 1000, 2000);
    expect(expected.length).toBeGreaterThan(0);
    expect(lines(el)).toEqual(expected.map((t) => [t.pixel, kindOf(t.type)]));
  });

  it('redraws when scaleMode changes', async () => {
    const el = await mountGrid({ ...TIME, scaleMode: 'beats' });
    el.scaleMode = 'temporal';
    await el.updateComplete;
    expect(lines(el)).toEqual(timeTicks(2000, 0, 1000).map((t) => [t.pixel, kindOf(t.type)]));
  });

  it('far zoomed out in beats mode: no stripes, a finite number of lines, no throw', async () => {
    const el = await mountGrid({ ...AT_100_PX, ...drawnSong({ ticksPerPixel: 1e9 }) });
    expect(stripes(el)).toEqual([]);
    const all = lines(el);
    expect(all.length).toBeLessThanOrEqual(1000);
    for (const [p] of all) expect(Number.isFinite(p)).toBe(true);
  });
});

describe('<daw-grid> lines and stripes', () => {
  it("draws a line at every one of the ruler's ticks, minorMinor included", async () => {
    const el = await mountGrid(AT_100_PX);
    const ruler = getCachedMusicalTicks({
      meterEntries: [{ tick: 0, numerator: 4, denominator: 4 }],
      ticksPerPixel: 9.6,
      startPixel: 0,
      endPixel: 1000,
      labelCharWidth: labelCharWidth(),
    }).ticks;
    expect(lines(el)).toEqual(ruler.map((t) => [t.pixel, kindOf(t.type)]));
    // At 100 px a beat the finest ticks are quarter beats: 25 px apart.
    const at = (x: number) => lines(el).filter(([p]) => p === x);
    expect(at(25)).toEqual([[25, 'minor']]);
    expect(at(100)).toEqual([[100, 'minor']]);
    expect(at(400)).toEqual([[400, 'major']]);
    expect(lines(el)).toHaveLength(40);
  });

  it('stripes every other beat, under the lines', async () => {
    const el = await mountGrid(AT_100_PX);
    expect(stripes(el)).toEqual([0, 200, 400, 600, 800].map((x) => [0, x, 100]));
    const chunk = chunksOf(el)[0];
    const kinds = [...chunk.children].map((c) => c.className.split(' ')[0]);
    expect(kinds.lastIndexOf('stripe')).toBeLessThan(kinds.indexOf('line'));
  });

  it('draws 4/4 lines and stripes for an empty meter list', async () => {
    const el = await mountGrid({ ...AT_100_PX, ...drawnSong({ ticksPerPixel: 9.6, meters: [] }) });
    expect(stripes(el).map(([, x]) => x)).toEqual([0, 200, 400, 600, 800]);
    expect(
      lines(el)
        .filter(([, k]) => k === 'major')
        .map(([p]) => p)
    ).toEqual([0, 400, 800]);
  });

  it('draws the visible chunk only, with the stripe that reaches into it cut at the edge', async () => {
    // 2.4 ticks per pixel: 400 px a beat. Only chunk 1 (1000 to 2000 px) is visible.
    const el = await mountGrid({
      scaleMode: 'beats',
      ...drawnSong({ ticksPerPixel: 2.4 }),
      length: 3000,
      visibleStart: 1000,
      visibleEnd: 2000,
    });
    // Beat 2 (800 to 1200 px) starts in chunk 0; beat 4 runs from 1600 to 2000 px.
    expect(stripes(el)).toEqual([
      [1, 0, 200],
      [1, 600, 400],
    ]);
    // An eighth of a beat is 50 px: 20 lines from 1000 px.
    expect(lines(el).map(([p]) => p)).toEqual(Array.from({ length: 20 }, (_, i) => 1000 + i * 50));
  });
});

describe('<daw-grid> colours', () => {
  it('reads the colours from the custom properties, with their defaults', () => {
    const css = styleText();
    expect(css).toMatch(
      /\.line \{[^}]*border-left: 1px solid var\(--daw-grid-minor-line, rgba\(255, 255, 255, 0\.06\)\)/
    );
    expect(css).toMatch(
      /\.line\.major \{[^}]*border-left-color: var\(--daw-grid-major-line, rgba\(255, 255, 255, 0\.1\)\)/
    );
    expect(css).toMatch(
      /\.stripe \{[^}]*background: var\(--daw-grid-highlight, rgba\(255, 255, 255, 0\.02\)\)/
    );
    expect(css).not.toContain('--daw-grid-bar-highlight');
  });

  it('keeps the colours out of inline styles, where they would beat the forced-colours rule', async () => {
    const el = await mountGrid(AT_100_PX);
    const els = el.shadowRoot!.querySelectorAll('.line, .stripe');
    expect(els.length).toBeGreaterThan(0);
    for (const e of els) {
      expect(e.getAttribute('style') ?? '').not.toMatch(/color|border|background/);
    }
  });

  // In forced colours the default lines (white at 6 to 10 % opacity) are gone
  // on the forced white. The grid opts out of forcing and draws every line in
  // GrayText, major solid and minor dashed (a shape, not a colour), and no
  // stripes, a tint no system colour has.
  it('forced colours: GrayText lines, minor dashed, major solid, no stripes', () => {
    const css = styleText();
    const media = css.slice(css.indexOf('@media (forced-colors: active)'));
    expect(media).toMatch(/:host \{ forced-color-adjust: none; \}/);
    expect(media).toMatch(
      new RegExp(`\\.line \\{ border-left: 1px dashed ${FORCED_SYSTEM_COLORS.gridLine}; \\}`)
    );
    // As specific as `.line.major`'s colour rule, so it replaces the colour too.
    expect(media).toMatch(
      new RegExp(`\\.line\\.major \\{ border-left: 1px solid ${FORCED_SYSTEM_COLORS.gridLine}; \\}`)
    );
    expect(media).toMatch(/\.stripe \{ display: none; \}/);
  });
});

describe('<daw-grid> rebuilds a chunk only when its lines change', () => {
  type Spyable = { _renderChunk: (left: number, right: number) => unknown };

  it('a re-render with the same inputs, a new height or a scroll in the same chunk rebuilds nothing', async () => {
    const el = await mountGrid({ ...AT_100_PX, length: 3000 });
    const build = vi.spyOn(el as unknown as Spyable, '_renderChunk');
    el.height = 150;
    el.musicalTime = { ...el.musicalTime, meters: [{ beat: 0, numerator: 4, denominator: 4 }] };
    el.visibleStart = 10;
    await el.updateComplete;
    expect(build).not.toHaveBeenCalled();
  });

  it('a time signature that begins at another beat rebuilds the chunk', async () => {
    const changingAt = (beat: number) => ({
      tempos: [],
      meters: [
        { beat: 0, numerator: 4, denominator: 4 },
        { beat, numerator: 3, denominator: 4 },
      ],
    });
    const el = await mountGrid({ ...AT_100_PX, musicalTime: changingAt(4) });
    const isMajor = (x: number) => lines(el).some(([p, kind]) => p === x && kind === 'major');
    expect(isMajor(700)).toBe(true);
    el.musicalTime = changingAt(8);
    await el.updateComplete;
    expect(isMajor(700)).toBe(false);
  });

  it('a scroll that brings a chunk in builds that chunk only', async () => {
    const el = await mountGrid({ ...AT_100_PX, length: 3000 });
    const build = vi.spyOn(el as unknown as Spyable, '_renderChunk');
    el.visibleEnd = 2000;
    await el.updateComplete;
    expect(build.mock.calls).toEqual([[1000, 2000]]);
  });

  it('a zoom rebuilds the visible chunks', async () => {
    const el = await mountGrid({ ...AT_100_PX, length: 3000 });
    const build = vi.spyOn(el as unknown as Spyable, '_renderChunk');
    Object.assign(el, drawnSong({ ticksPerPixel: 4.8 }));
    await el.updateComplete;
    expect(build).toHaveBeenCalledTimes(1);
    expect(lines(el).find(([p]) => p === 200)).toEqual([200, 'minor']);
  });
});
