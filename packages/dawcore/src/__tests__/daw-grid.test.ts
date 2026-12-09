import { describe, it, expect, beforeAll, afterEach, vi } from 'vitest';
import { computeTimeTicks, FORCED_GRID_MINOR_DASH } from '@waveform-playlist/core';
import type { DawGridElement } from '../elements/daw-grid';
import { forcedColors, restoreMatchMedia } from './helpers/forced-colors';
import { labelCharWidth } from '../utils/ruler-label-width';

beforeAll(async () => {
  await import('../elements/daw-grid');
});

/**
 * What the grid drew: each stroked path with its style, each filled rectangle
 * with its fill, and the line dash each path was stroked with (in the order of
 * `strokes`).
 */
function recordingContext() {
  const strokes: Array<{ strokeStyle: string; xs: number[] }> = [];
  const fills: Array<{ fillStyle: string; x: number; width: number }> = [];
  const dashes: number[][] = [];
  let dash: number[] = [];
  let xs: number[] = [];
  const ctx = {
    strokeStyle: '#000000',
    fillStyle: '#000000',
    lineWidth: 1,
    resetTransform: vi.fn(),
    setTransform: vi.fn(),
    scale: vi.fn(),
    clearRect: vi.fn(),
    fillRect: (x: number, _y: number, width: number) => {
      fills.push({ fillStyle: ctx.fillStyle, x, width });
    },
    beginPath: () => {
      xs = [];
    },
    moveTo: (x: number) => {
      xs.push(x);
    },
    lineTo: (x: number) => {
      xs.push(x);
    },
    setLineDash: (segments: number[]) => {
      dash = [...segments];
    },
    stroke: () => {
      strokes.push({ strokeStyle: ctx.strokeStyle, xs });
      dashes.push(dash);
    },
  };
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
    () => ctx as unknown as CanvasRenderingContext2D
  );
  return { strokes, fills, dashes };
}

async function mountGrid(
  props: Partial<DawGridElement>,
  cssVars: Record<string, string> = {}
): Promise<DawGridElement> {
  const el = document.createElement('daw-grid') as DawGridElement;
  for (const [name, value] of Object.entries(cssVars)) el.style.setProperty(name, value);
  Object.assign(el, { height: 100, ...props });
  document.body.appendChild(el);
  await el.updateComplete;
  return el;
}

/** 960 ppqn at 9.6 ticks per pixel: 100 px a quarter-note beat. */
const AT_100_PX = {
  scaleMode: 'beats' as const,
  ppqn: 960,
  ticksPerPixel: 9.6,
  length: 1000,
  visibleStart: 0,
  visibleEnd: 1000,
};

afterEach(() => {
  document.body.innerHTML = '';
  vi.restoreAllMocks();
  restoreMatchMedia();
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

  it('renders canvas chunks when length > 0', async () => {
    const el = document.createElement('daw-grid');
    el.length = 2000;
    el.height = 100;
    el.ticksPerPixel = 4;
    el.meterEntries = [{ tick: 0, numerator: 4, denominator: 4 }];
    document.body.appendChild(el);

    // Wait for Lit update cycle.
    await el.updateComplete;

    const canvases = el.shadowRoot?.querySelectorAll('canvas');
    expect(canvases?.length).toBeGreaterThan(0);

    document.body.removeChild(el);
  });

  it('renders no canvases when length is 0', async () => {
    const el = document.createElement('daw-grid');
    el.length = 0;
    document.body.appendChild(el);

    await el.updateComplete;

    const canvases = el.shadowRoot?.querySelectorAll('canvas');
    expect(canvases?.length).toBe(0);

    document.body.removeChild(el);
  });

  it('has expected default property values', () => {
    const el = document.createElement('daw-grid');
    expect(el.ticksPerPixel).toBe(24);
    expect(el.meterEntries).toEqual([{ tick: 0, numerator: 4, denominator: 4 }]);
    expect(el.ppqn).toBe(960);
    expect(el.visibleStart).toBe(0);
    expect(el.visibleEnd).toBe(window.innerWidth * 2.5);
    expect(el.length).toBe(0);
    expect(el.height).toBe(200);
  });

  it('renders 2 chunks for 1500px content', async () => {
    const el = document.createElement('daw-grid');
    el.length = 1500;
    el.height = 100;
    el.ticksPerPixel = 4;
    document.body.appendChild(el);

    await el.updateComplete;

    const canvases = el.shadowRoot?.querySelectorAll('canvas');
    // 1500px with 1000px chunks → 2 chunks
    expect(canvases?.length).toBe(2);

    document.body.removeChild(el);
  });

  it('respects visibleStart/visibleEnd for virtual scrolling', async () => {
    const el = document.createElement('daw-grid');
    el.length = 5000;
    el.height = 100;
    el.ticksPerPixel = 4;
    // Only show the second 1000px chunk
    el.visibleStart = 1000;
    el.visibleEnd = 2000;
    document.body.appendChild(el);

    await el.updateComplete;

    const canvases = el.shadowRoot?.querySelectorAll('canvas');
    // Only chunk index 1 (1000–2000px) should be rendered
    expect(canvases?.length).toBe(1);
    expect((canvases?.[0] as HTMLElement).dataset.index).toBe('1');

    document.body.removeChild(el);
  });
});

describe('<daw-grid> time mode', () => {
  const TIME = {
    samplesPerPixel: 1000,
    sampleRate: 48000,
    length: 2000,
    visibleStart: 0,
    visibleEnd: 1000,
  };

  it('defaults to time mode', () => {
    expect(document.createElement('daw-grid').scaleMode).toBe('temporal');
  });

  it('draws a line at every computeTimeTicks pixel in time mode, and no stripes', async () => {
    const { strokes, fills } = recordingContext();
    await mountGrid(TIME, { '--daw-grid-highlight': 'rgb(3, 3, 3)' });
    const expected = computeTimeTicks({
      samplesPerPixel: 1000,
      sampleRate: 48000,
      width: 2000,
      startPixel: 0,
      endPixel: 1000,
      labelCharWidth: labelCharWidth(),
    }).map((t) => t.pixel + 0.5);
    expect(expected.length).toBeGreaterThan(0);
    expect(strokes.map((s) => s.xs[0])).toEqual(expected);
    expect(fills.filter((f) => f.fillStyle === 'rgb(3, 3, 3)')).toEqual([]);
  });

  it('dashes minor lines with the core dash in forced colours', async () => {
    forcedColors(true);
    const { strokes, dashes } = recordingContext();
    await mountGrid(TIME);
    const ticks = computeTimeTicks({
      samplesPerPixel: 1000,
      sampleRate: 48000,
      width: 2000,
      startPixel: 0,
      endPixel: 1000,
      labelCharWidth: labelCharWidth(),
    });
    expect(ticks.some((t) => t.type !== 'major')).toBe(true);
    expect(ticks.some((t) => t.type === 'major')).toBe(true);
    const minor = FORCED_GRID_MINOR_DASH.join();
    ticks.forEach((t, i) => {
      expect(strokes[i].xs[0]).toBe(t.pixel + 0.5);
      expect(dashes[i].join()).toBe(t.type === 'major' ? '' : minor);
    });
  });

  it('draws the visible chunk only, in time mode', async () => {
    const { strokes } = recordingContext();
    await mountGrid({ ...TIME, length: 2500, visibleStart: 1000, visibleEnd: 2000 });
    const expected = computeTimeTicks({
      samplesPerPixel: 1000,
      sampleRate: 48000,
      width: 2500,
      startPixel: 1000,
      endPixel: 2000,
      labelCharWidth: labelCharWidth(),
    }).map((t) => t.pixel - 1000 + 0.5);
    expect(expected.length).toBeGreaterThan(0);
    expect(strokes.map((s) => s.xs[0])).toEqual(expected);
  });

  it('redraws when scaleMode changes', async () => {
    const { strokes } = recordingContext();
    const el = await mountGrid({ ...TIME, scaleMode: 'beats', ticksPerPixel: 9.6, ppqn: 960 });
    const before = strokes.length;
    el.scaleMode = 'temporal';
    await el.updateComplete;
    const expected = computeTimeTicks({
      samplesPerPixel: 1000,
      sampleRate: 48000,
      width: 2000,
      startPixel: 0,
      endPixel: 1000,
      labelCharWidth: labelCharWidth(),
    }).map((t) => t.pixel + 0.5);
    expect(strokes.slice(before).map((s) => s.xs[0])).toEqual(expected);
  });

  it('far zoomed out in beats mode: no stripes, a finite number of lines, no throw', async () => {
    const { strokes, fills } = recordingContext();
    await mountGrid(
      { ...AT_100_PX, ticksPerPixel: 1e9 },
      { '--daw-grid-highlight': 'rgb(3, 3, 3)' }
    );
    expect(fills.filter((f) => f.fillStyle === 'rgb(3, 3, 3)')).toEqual([]);
    expect(strokes.length).toBeLessThanOrEqual(1000);
  });
});

describe('<daw-grid> lines and stripes', () => {
  const colours = {
    '--daw-grid-major-line': 'rgb(1, 1, 1)',
    '--daw-grid-minor-line': 'rgb(2, 2, 2)',
    '--daw-grid-highlight': 'rgb(3, 3, 3)',
  };

  it('strokes a line at every ruler tick, minorMinor included', async () => {
    const { strokes } = recordingContext();
    await mountGrid(AT_100_PX, colours);
    // At 100 px a beat the finest ticks are quarter beats: 25 px apart.
    const at = (x: number) => strokes.filter((s) => s.xs.includes(x + 0.5));
    expect(at(25)).toEqual([{ strokeStyle: 'rgb(2, 2, 2)', xs: [25.5, 25.5] }]);
    expect(at(100)).toEqual([{ strokeStyle: 'rgb(2, 2, 2)', xs: [100.5, 100.5] }]);
    expect(at(400)).toEqual([{ strokeStyle: 'rgb(1, 1, 1)', xs: [400.5, 400.5] }]);
    expect(strokes).toHaveLength(40);
  });

  it('fills every other beat in --daw-grid-highlight, not --daw-grid-bar-highlight', async () => {
    const { fills } = recordingContext();
    await mountGrid(AT_100_PX, { ...colours, '--daw-grid-bar-highlight': 'rgb(9, 9, 9)' });
    expect(fills).toEqual(
      [0, 200, 400, 600, 800].map((x) => ({ fillStyle: 'rgb(3, 3, 3)', x, width: 100 }))
    );
  });

  it('draws the default colours when no variable is set', async () => {
    const { strokes, fills } = recordingContext();
    await mountGrid(AT_100_PX);
    expect(fills[0].fillStyle).toBe('rgba(255,255,255,0.02)');
    expect(strokes.find((s) => s.xs[0] === 0.5)?.strokeStyle).toBe('rgba(255,255,255,0.1)');
    expect(strokes.find((s) => s.xs[0] === 25.5)?.strokeStyle).toBe('rgba(255,255,255,0.06)');
  });

  it('draws 4/4 lines and stripes for an empty meter list', async () => {
    const { strokes, fills } = recordingContext();
    await mountGrid({ ...AT_100_PX, meterEntries: [] }, colours);
    expect(fills.map((f) => f.x)).toEqual([0, 200, 400, 600, 800]);
    expect(strokes.filter((s) => s.strokeStyle === 'rgb(1, 1, 1)').map((s) => s.xs[0])).toEqual([
      0.5, 400.5, 800.5,
    ]);
  });

  it('draws the visible chunk only, with the stripe that reaches into it', async () => {
    const { strokes, fills } = recordingContext();
    // 2.4 ticks per pixel: 400 px a beat. Only chunk 1 (1000 to 2000 px) is visible.
    await mountGrid(
      {
        scaleMode: 'beats',
        ppqn: 960,
        ticksPerPixel: 2.4,
        length: 3000,
        visibleStart: 1000,
        visibleEnd: 2000,
      },
      colours
    );
    // Beat 2 (800 to 1200 px) starts in chunk 0; beat 4 starts at 1600 px.
    expect(fills).toEqual([
      { fillStyle: 'rgb(3, 3, 3)', x: -200, width: 400 },
      { fillStyle: 'rgb(3, 3, 3)', x: 600, width: 400 },
    ]);
    // An eighth of a beat is 50 px: 20 lines from 1000 px, chunk-local 0 to 950.
    expect(strokes.map((s) => s.xs[0])).toEqual(Array.from({ length: 20 }, (_, i) => i * 50 + 0.5));
  });
});

// #1140: a canvas keeps its own colours in forced colours, and the grid's
// default lines are white at 6 to 10 % opacity: gone on the forced white. In
// forced colours the lines are drawn in GrayText, major solid and minor
// dashed (the difference is a shape, not a colour), and the stripes, a tint
// no system colour has, are not drawn.
describe('<daw-grid> in forced colours', () => {
  const colours = {
    '--daw-grid-major-line': 'rgb(1, 1, 1)',
    '--daw-grid-minor-line': 'rgb(2, 2, 2)',
    '--daw-grid-highlight': 'rgb(3, 3, 3)',
  };

  it('draws major lines solid and the others dashed, all in GrayText, and no stripes', async () => {
    forcedColors(true);
    const { strokes, fills, dashes } = recordingContext();
    await mountGrid(AT_100_PX, colours);
    expect(fills).toEqual([]);
    expect(strokes).toHaveLength(40);
    for (const stroke of strokes) expect(stroke.strokeStyle).toBe('GrayText');
    const dashAt = (x: number) => dashes[strokes.findIndex((s) => s.xs[0] === x + 0.5)];
    // Bars at 0 and 400 px; a beat at 100, a quarter beat at 25.
    expect(dashAt(0)).toEqual([]);
    expect(dashAt(400)).toEqual([]);
    expect(dashAt(100).length).toBeGreaterThan(0);
    expect(dashAt(25)).toEqual(dashAt(100));
  });

  it('draws solid lines again after forced colours turn off', async () => {
    const setForced = forcedColors(true);
    const { strokes, fills, dashes } = recordingContext();
    const el = await mountGrid(AT_100_PX, colours);
    const forcedStrokes = strokes.length;

    setForced(false);
    await el.updateComplete;
    const after = strokes.slice(forcedStrokes);
    expect(after).toHaveLength(40);
    expect(after.find((s) => s.xs[0] === 25.5)?.strokeStyle).toBe('rgb(2, 2, 2)');
    expect(dashes.slice(forcedStrokes).every((d) => d.length === 0)).toBe(true);
    expect(fills.map((f) => f.fillStyle)).toEqual(Array(5).fill('rgb(3, 3, 3)'));
  });

  it('redraws in GrayText when forced colours turn on', async () => {
    const setForced = forcedColors(false);
    const { strokes } = recordingContext();
    const el = await mountGrid(AT_100_PX, colours);
    setForced(true);
    await el.updateComplete;
    expect(strokes.slice(40).map((s) => s.strokeStyle)).toEqual(Array(40).fill('GrayText'));
  });
});
