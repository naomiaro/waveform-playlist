import { describe, it, expect, beforeAll, afterEach, vi } from 'vitest';
import { forcedColors, restoreMatchMedia } from './helpers/forced-colors';
import type { DawRulerElement } from '../elements/daw-ruler';
import { DEFAULT_TIMESCALE_HEIGHT } from '@waveform-playlist/core';
import { drawnSong } from './helpers/even-bars';

beforeAll(async () => {
  await import('../elements/daw-ruler');
});

/** One stroked path: its segments, with the style it was stroked in. */
interface Stroke {
  strokeStyle: string;
  globalAlpha: number;
  segments: Array<{ from: [number, number]; to: [number, number] }>;
}

/** A 2D context that records each stroke with the style current at that stroke. */
function recordingContext() {
  const strokes: Stroke[] = [];
  let path: Stroke['segments'] = [];
  let at: [number, number] = [0, 0];
  const ctx = {
    strokeStyle: '#000000',
    fillStyle: '#000000',
    globalAlpha: 1,
    lineWidth: 1,
    resetTransform: vi.fn(),
    setTransform: vi.fn(),
    scale: vi.fn(),
    clearRect: vi.fn(),
    fillRect: vi.fn(),
    beginPath: () => {
      path = [];
    },
    moveTo: (x: number, y: number) => {
      at = [x, y];
    },
    lineTo: (x: number, y: number) => {
      path.push({ from: at, to: [x, y] });
      at = [x, y];
    },
    stroke: () => {
      strokes.push({ strokeStyle: ctx.strokeStyle, globalAlpha: ctx.globalAlpha, segments: path });
    },
  };
  return { ctx, strokes };
}

function mockCanvasContext() {
  const recorder = recordingContext();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
    () => recorder.ctx as unknown as CanvasRenderingContext2D
  );
  return recorder;
}

async function mountRuler(
  props: Partial<DawRulerElement>,
  cssVars: Record<string, string> = {}
): Promise<DawRulerElement> {
  const el = document.createElement('daw-ruler') as DawRulerElement;
  for (const [name, value] of Object.entries(cssVars)) el.style.setProperty(name, value);
  Object.assign(el, props);
  document.body.appendChild(el);
  await el.updateComplete;
  return el;
}

function canvasIndices(el: DawRulerElement): number[] {
  return [...el.shadowRoot!.querySelectorAll('canvas')].map((c) => Number(c.dataset.index));
}

function labelSpans(el: DawRulerElement): HTMLSpanElement[] {
  return [...el.shadowRoot!.querySelectorAll<HTMLSpanElement>('span.label')];
}

function leftOf(span: HTMLSpanElement): number {
  return parseFloat(span.style.left);
}

/** Each label is drawn once: no text repeats across the rendered chunks. */
function expectUniqueLabels(el: DawRulerElement) {
  const texts = labelSpans(el).map((s) => s.textContent);
  expect(texts.length).toBeGreaterThan(0);
  expect(new Set(texts).size).toBe(texts.length);
}

/** The segments stroked from (x0, y0) to (x1, y1) where `match` holds, with their style. */
function segmentsWhere(
  strokes: Stroke[],
  match: (seg: Stroke['segments'][number]) => boolean
): Array<Stroke['segments'][number] & { strokeStyle: string; globalAlpha: number }> {
  return strokes.flatMap((s) =>
    s.segments
      .filter(match)
      .map((seg) => ({ ...seg, strokeStyle: s.strokeStyle, globalAlpha: s.globalAlpha }))
  );
}

/** The vertical tick segments stroked at `x`, local to their canvas. */
function ticksAt(strokes: Stroke[], x: number) {
  return segmentsWhere(strokes, (seg) => seg.from[0] === x && seg.to[0] === x);
}

/** 10 hours at 128 samples per pixel, scrolled to its last two chunks. */
const TEN_HOURS_AT_THE_END = {
  duration: 36_000,
  ...drawnSong({ timebase: 'seconds', samplesPerPixel: 128 }),
  visibleStart: 13_498_000,
  visibleEnd: 13_500_000,
};

afterEach(() => {
  document.body.innerHTML = '';
  document.documentElement.style.fontSize = '';
  vi.restoreAllMocks();
  restoreMatchMedia();
});

describe('DawRulerElement', () => {
  it('is registered as a custom element', () => {
    expect(customElements.get('daw-ruler')).toBeDefined();
  });

  it('uses Shadow DOM', () => {
    const el = document.createElement('daw-ruler');
    document.body.appendChild(el);
    expect(el.shadowRoot).toBeTruthy();
    document.body.removeChild(el);
  });

  it('has default property values', () => {
    const el = document.createElement('daw-ruler');
    expect(el.axis).toMatchObject({
      timebase: 'seconds',
      samplesPerPixel: 1024,
      sampleRate: 48000,
    });
    expect(el.duration).toBe(0);
    expect(el.rulerHeight).toBe(DEFAULT_TIMESCALE_HEIGHT);
    expect(el.visibleStart).toBe(0);
    expect(el.visibleEnd).toBe(window.innerWidth * 2.5);
  });
});

describe('<daw-ruler> of minutes over even bars', () => {
  it('has the seconds where the song has them', async () => {
    mockCanvasContext();
    // 200 px to a beat: a second is 400 px at 120 bpm and 200 px from beat 2 (1 s).
    const tempos = [
      { beat: 0, bpm: 120 },
      { beat: 2, bpm: 60 },
    ];
    const song = drawnSong({ tempos, ticksPerPixel: 4.8 });
    const el = await mountRuler({ duration: 4, ...song, visibleStart: 0, visibleEnd: 1000 });
    const at = new Map(labelSpans(el).map((span) => [span.textContent!.trim(), leftOf(span)]));
    const second = (n: number) =>
      [...at].find(([text]) => new RegExp(`0:0?${n}(\\.0+)?$`).test(text))![1];
    expect(second(2) - second(1)).toBe(200);
    expect(second(3) - second(2)).toBe(200);
  });
});

describe('<daw-ruler> draws only the visible chunks', () => {
  it.each([
    ['a duration of 1e300 s at the default zoom', { duration: 1e300 }],
    [
      'a duration of 1e300 s in one pixel',
      { duration: 1e300, ...drawnSong({ timebase: 'seconds', samplesPerPixel: 1e305 }) },
    ],
  ])('renders %s with at most 3 canvases', async (_name, props) => {
    mockCanvasContext();
    const el = await mountRuler(props);
    const indices = canvasIndices(el);
    expect(indices.length).toBeGreaterThan(0);
    expect(indices.length).toBeLessThanOrEqual(3);
  });

  it('renders the chunks of the visible range of a 10 hour timeline, with their labels', async () => {
    mockCanvasContext();
    const el = await mountRuler(TEN_HOURS_AT_THE_END);
    expect(canvasIndices(el)).toEqual([13498, 13499]);

    const spans = labelSpans(el);
    // 9:59:58 is at pixel 35998 * 48000 / 128 = 13,499,250; its label is 2 px right of it.
    // At 375 px a second the minor step is 0.5 s, so every label prints one decimal.
    const label = spans.find((s) => s.textContent === '9:59:58.0');
    expect(label?.style.left).toBe('13499252px');
    // No label outside the visible chunks.
    for (const span of spans) {
      expect(leftOf(span)).toBeGreaterThanOrEqual(13_498_000 + 2);
      expect(leftOf(span)).toBeLessThan(13_500_000 + 2);
    }
    expectUniqueLabels(el);
  });

  it('renders no chunk before the visible range in beats mode, and no label past the width', async () => {
    mockCanvasContext();
    const el = await mountRuler({
      scaleMode: 'beats',
      totalWidth: 6500,
      ...drawnSong({ ticksPerPixel: 4 }),
      visibleStart: 5000,
      visibleEnd: 7000,
    });
    expect(canvasIndices(el)).toEqual([5, 6]);

    const spans = labelSpans(el);
    expect(spans.length).toBeGreaterThan(0);
    for (const span of spans) {
      expect(leftOf(span)).toBeGreaterThanOrEqual(5000 + 2);
      expect(leftOf(span)).toBeLessThan(6500 + 2);
    }
    expectUniqueLabels(el);
  });

  it('follows a change of the visible range, with labels for its chunks only', async () => {
    mockCanvasContext();
    // 600 s at 1024 samples per pixel is 28,125 px: 29 chunks.
    const el = await mountRuler({ duration: 600, visibleStart: 0, visibleEnd: 1500 });
    expect(canvasIndices(el)).toEqual([0, 1]);
    expect(Math.max(...labelSpans(el).map(leftOf))).toBeLessThan(2000 + 2);
    expectUniqueLabels(el);

    el.visibleStart = 20_000;
    el.visibleEnd = 21_500;
    await el.updateComplete;
    expect(canvasIndices(el)).toEqual([20, 21]);
    const lefts = labelSpans(el).map(leftOf);
    expect(Math.min(...lefts)).toBeGreaterThanOrEqual(20_000 + 2);
    expect(Math.max(...lefts)).toBeLessThan(22_000 + 2);
    expectUniqueLabels(el);
  });

  it('keeps a label whose tick is near a chunk edge, drawn once', async () => {
    mockCanvasContext();
    // 512 samples per pixel: 0:21 is at pixel 21 * 48000 / 512 = 1968, 32 px
    // before the end of chunk 1. Chunk 2 is not rendered.
    const el = await mountRuler({
      duration: 600,
      ...drawnSong({ timebase: 'seconds', samplesPerPixel: 512 }),
      visibleStart: 1000,
      visibleEnd: 2000,
    });
    expect(canvasIndices(el)).toEqual([1]);
    const label = labelSpans(el).find((s) => s.textContent === '0:21');
    expect(label?.style.left).toBe(`${1968 + 2}px`);

    // With chunk 2 rendered too, the label near the boundary is still drawn once.
    el.visibleEnd = 3000;
    await el.updateComplete;
    expect(canvasIndices(el)).toEqual([1, 2]);
    expect(
      labelSpans(el)
        .filter((s) => s.textContent === '0:21')
        .map(leftOf)
    ).toEqual([1970]);
    expectUniqueLabels(el);
  });

  it('renders nothing for a visible range that is not a finite number', async () => {
    mockCanvasContext();
    const el = await mountRuler({ duration: 600, visibleStart: 0, visibleEnd: Infinity });
    expect(canvasIndices(el)).toEqual([]);
    expect(labelSpans(el)).toEqual([]);
  });
});

describe('<daw-ruler> labels', () => {
  it('hides the drawing and its labels from assistive technology', async () => {
    mockCanvasContext();
    const el = await mountRuler({ duration: 60, visibleStart: 0, visibleEnd: 2000 });
    const container = el.shadowRoot!.querySelector('.container');
    expect(container?.getAttribute('aria-hidden')).toBe('true');
    const spans = labelSpans(el);
    expect(spans.length).toBeGreaterThan(0);
    for (const span of spans) {
      expect(span.closest('[aria-hidden="true"]')).not.toBeNull();
    }
    // The page's attributes stay its own.
    expect(el.hasAttribute('aria-hidden')).toBe(false);
  });

  it('gives major labels the class major and minor labels the class minor', async () => {
    mockCanvasContext();
    // 1024 samples per pixel at 48000 Hz: majors at 0:00, 0:10…, minors at 0:05, 0:15….
    const el = await mountRuler({ duration: 60, visibleStart: 0, visibleEnd: 2000 });
    const spans = labelSpans(el);
    const byText = (text: string) => spans.find((s) => s.textContent === text);
    expect(byText('0:00')?.classList.contains('major')).toBe(true);
    expect(byText('0:00')?.classList.contains('minor')).toBe(false);
    expect(byText('0:05')?.classList.contains('minor')).toBe(true);
    expect(byText('0:05')?.classList.contains('major')).toBe(false);
    expect(byText('0:05')?.style.left).toBe(`${234 + 2}px`);
    expect(spans.some((s) => s.classList.contains('centered'))).toBe(false);
  });

  it('styles major labels bold and minor labels in the minor label colour', () => {
    const DawRuler = customElements.get('daw-ruler') as unknown as {
      styles: { cssText: string };
    };
    const css = DawRuler.styles.cssText.replace(/\s+/g, ' ');
    expect(css).toMatch(/\.label\.major \{[^}]*font-weight: bold/);
    expect(css).toMatch(
      /\.label\.minor \{[^}]*color: var\( ?--daw-ruler-minor-label-color, color-mix\(in srgb, var\(--daw-ruler-color, #c49a6c\) 75%, transparent\) ?\)/
    );
  });

  it('draws a line along its bottom edge in the ruler colour, inside its height', () => {
    const DawRuler = customElements.get('daw-ruler') as unknown as {
      styles: { cssText: string };
    };
    const css = DawRuler.styles.cssText.replace(/\s+/g, ' ');
    const container = css.match(/\.container \{([^}]*)\}/)?.[1] ?? '';
    expect(container).toMatch(/border-bottom: 1px solid var\(--daw-ruler-color, #c49a6c\)/);
    expect(container).toMatch(/box-sizing: border-box/);
    // The canvases end on the line, as React's TimeScale: anchored to the bottom.
    const canvas = css.match(/canvas \{([^}]*)\}/)?.[1] ?? '';
    expect(canvas).toMatch(/bottom: 0/);
    expect(canvas).not.toMatch(/top:/);
    // The canvas row above the container is cut where no ancestor clips (<daw-player>).
    expect(container).toMatch(/overflow-y: clip/);
  });

  it('spaces labels by the root font size', async () => {
    mockCanvasContext();
    const texts = (el: DawRulerElement) => labelSpans(el).map((s) => s.textContent);
    expect(texts(await mountRuler(TEN_HOURS_AT_THE_END))).toContain('9:59:58.5');
    document.body.innerHTML = '';

    // At 48 px a label character is 0.625 * 0.7 * 48 = 21 px wide, too wide
    // for the half-second labels 187 px apart.
    document.documentElement.style.fontSize = '48px';
    const large = texts(await mountRuler(TEN_HOURS_AT_THE_END));
    expect(large).toContain('9:59:58.0');
    expect(large).not.toContain('9:59:58.5');
  });
});

describe('<daw-ruler> ticks', () => {
  it('draws ticks from the bottom: major full height, minor half, minorMinor a quarter', async () => {
    const { strokes } = mockCanvasContext();
    // Chunk 0 at 1024 samples per pixel: major 0, minorMinor 46, minor 234.
    await mountRuler({ duration: 60, visibleStart: 0, visibleEnd: 900, rulerHeight: 32 });
    expect(ticksAt(strokes, 0.5)).toMatchObject([{ from: [0.5, 32], to: [0.5, 0] }]);
    expect(ticksAt(strokes, 234.5)).toMatchObject([{ from: [234.5, 32], to: [234.5, 16] }]);
    expect(ticksAt(strokes, 46.5)).toMatchObject([{ from: [46.5, 32], to: [46.5, 24] }]);
  });

  it('draws only vertical ticks, no line across the ruler', async () => {
    const { strokes } = mockCanvasContext();
    // 60 s at 1024 samples per pixel is 2813 px: chunks 0 and 1 are visible.
    await mountRuler({ duration: 60, visibleStart: 0, visibleEnd: 1500, rulerHeight: 30 });
    const all = segmentsWhere(strokes, () => true);
    expect(all.length).toBeGreaterThan(0);
    expect(all.filter((seg) => seg.from[0] !== seg.to[0])).toEqual([]);
  });

  it('draws minor ticks in the ruler colour at 60 % when no minor colour is set', async () => {
    const { strokes } = mockCanvasContext();
    await mountRuler(
      { duration: 60, visibleStart: 0, visibleEnd: 900 },
      { '--daw-ruler-color': '#123456' }
    );
    expect(ticksAt(strokes, 0.5)).toMatchObject([{ strokeStyle: '#123456', globalAlpha: 1 }]);
    for (const x of [46.5, 234.5]) {
      expect(ticksAt(strokes, x)).toMatchObject([{ strokeStyle: '#123456', globalAlpha: 0.6 }]);
    }
  });

  it('draws minor ticks in --daw-ruler-minor-tick-color, solid, when it is set', async () => {
    const { strokes } = mockCanvasContext();
    await mountRuler(
      { duration: 60, visibleStart: 0, visibleEnd: 900 },
      { '--daw-ruler-minor-tick-color': '#abcdef' }
    );
    expect(ticksAt(strokes, 0.5)).toMatchObject([{ strokeStyle: '#c49a6c', globalAlpha: 1 }]);
    for (const x of [46.5, 234.5]) {
      expect(ticksAt(strokes, x)).toMatchObject([{ strokeStyle: '#abcdef', globalAlpha: 1 }]);
    }
  });

  it('in forced colours draws every tier in CanvasText, solid', async () => {
    forcedColors(true);
    const { strokes } = mockCanvasContext();
    await mountRuler(
      { duration: 60, visibleStart: 0, visibleEnd: 900 },
      { '--daw-ruler-color': '#123456', '--daw-ruler-minor-tick-color': '#abcdef' }
    );
    // The major at 0, the minorMinor at 46 and the minor at 234.
    expect(ticksAt(strokes, 0.5)).toMatchObject([{ strokeStyle: 'CanvasText', globalAlpha: 1 }]);
    for (const x of [46.5, 234.5]) {
      expect(ticksAt(strokes, x)).toMatchObject([{ strokeStyle: 'CanvasText', globalAlpha: 1 }]);
    }
  });

  it('redraws in CanvasText when forced colours turn on, and in its colours when they turn off', async () => {
    const setForced = forcedColors(false);
    const { strokes } = mockCanvasContext();
    const el = await mountRuler({ duration: 60, visibleStart: 0, visibleEnd: 900 });
    const minor = () => ticksAt(strokes, 234.5).slice(-1)[0];
    expect(minor()).toMatchObject({ strokeStyle: '#c49a6c', globalAlpha: 0.6 });

    setForced(true);
    await el.updateComplete;
    expect(minor()).toMatchObject({ strokeStyle: 'CanvasText', globalAlpha: 1 });

    setForced(false);
    await el.updateComplete;
    expect(minor()).toMatchObject({ strokeStyle: '#c49a6c', globalAlpha: 0.6 });
  });

  it('follows a change of forced colours made while it was out of the page', async () => {
    const setForced = forcedColors(false);
    const { strokes } = mockCanvasContext();
    const el = await mountRuler({ duration: 60, visibleStart: 0, visibleEnd: 900 });
    el.remove();
    setForced(true);
    document.body.appendChild(el);
    await el.updateComplete;
    expect(ticksAt(strokes, 234.5).slice(-1)[0]).toMatchObject({
      strokeStyle: 'CanvasText',
      globalAlpha: 1,
    });
  });

  it('does not render again when it moves with no change of forced colours', async () => {
    forcedColors(false);
    mockCanvasContext();
    const el = await mountRuler({ duration: 60, visibleStart: 0, visibleEnd: 900 });
    const other = document.createElement('div');
    document.body.appendChild(other);
    other.appendChild(el);
    expect(el.isUpdatePending).toBe(false);
    el.remove();
    document.body.appendChild(el);
    expect(el.isUpdatePending).toBe(false);
  });

  it('draws each tick on its own chunk, at its local pixel', async () => {
    const { strokes } = mockCanvasContext();
    // Beats at 4 ticks per pixel: a bar every 960 px, so bar 3 is at pixel 1920.
    await mountRuler({
      scaleMode: 'beats',
      totalWidth: 3000,
      ...drawnSong({ ticksPerPixel: 4 }),
      visibleStart: 1000,
      visibleEnd: 2500,
    });
    // Chunk 1 starts at 1000: bar 3 is drawn at its local pixel 920, full height.
    expect(ticksAt(strokes, 920.5)).toMatchObject([{ from: [920.5, 30], to: [920.5, 0] }]);
    expect(ticksAt(strokes, 1920.5)).toEqual([]);
    // A chunk strokes only its own ticks: none left of it or past its width.
    const tickXs = segmentsWhere(strokes, (seg) => seg.from[0] === seg.to[0]).map(
      (seg) => seg.from[0]
    );
    expect(tickXs.length).toBeGreaterThan(0);
    expect(tickXs.every((x) => x > 0 && x < 1000)).toBe(true);
  });
});
