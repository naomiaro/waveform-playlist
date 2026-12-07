// #1140: a canvas keeps its own colours in forced colours, so the bars stayed
// `--daw-wave-color` (2.57:1 on the forced white). In forced colours they are
// drawn in CanvasText, solid, and redrawn when forced colours turn on or off.
import { describe, it, expect, beforeAll, vi, beforeEach, afterEach } from 'vitest';
import type { DawWaveformElement } from '../elements/daw-waveform';
import { forcedColors, restoreMatchMedia } from './helpers/forced-colors';

let rafCallbacks: Array<(time: number) => void>;

function flushRaf() {
  const cbs = rafCallbacks.splice(0);
  cbs.forEach((cb) => cb(performance.now()));
}

/** A 2D context that records the fill style each bar is drawn with. */
function recordingCtx() {
  const fills: Array<{ op: string; fillStyle: string }> = [];
  const ctx: Record<string, unknown> = {
    fillStyle: '#000000',
    clearRect: vi.fn(),
    resetTransform: vi.fn(),
    save: vi.fn(),
    restore: vi.fn(),
    clip: vi.fn(),
    scale: vi.fn(),
    beginPath: vi.fn(),
    rect: vi.fn(),
    roundRect: vi.fn(),
    fillRect: () => fills.push({ op: 'fillRect', fillStyle: ctx.fillStyle as string }),
    fill: () => fills.push({ op: 'fill', fillStyle: ctx.fillStyle as string }),
  };
  return { ctx, fills };
}

beforeAll(async () => {
  await import('../elements/daw-waveform');
});

let el: HTMLElement | null = null;

const PEAKS = new Int16Array([-16384, 16384, -16384, 16384, -16384, 16384, -16384, 16384]);

/** A waveform with bars, drawn, its canvas drawing into `ctx`. */
async function mountWaveform(
  setup: (el: DawWaveformElement) => void,
  ctx: Record<string, unknown>
): Promise<DawWaveformElement> {
  const wf = document.createElement('daw-waveform') as DawWaveformElement;
  el = wf;
  wf.style.setProperty('--daw-wave-color', '#c49a6c');
  setup(wf);
  document.body.appendChild(wf);
  await wf.updateComplete;
  const canvas = wf.shadowRoot!.querySelector('canvas')!;
  vi.spyOn(canvas, 'getContext').mockReturnValue(ctx as unknown as CanvasRenderingContext2D);
  wf.peaks = PEAKS;
  flushRaf();
  return wf;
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
  restoreMatchMedia();
});

describe('DawWaveformElement in forced colours', () => {
  it('draws the bars in CanvasText, not --daw-wave-color', async () => {
    forcedColors(true);
    const { ctx, fills } = recordingCtx();
    await mountWaveform((w) => {
      w.length = 4;
    }, ctx);
    expect(fills.length).toBeGreaterThan(0);
    for (const fill of fills) expect(fill).toEqual({ op: 'fillRect', fillStyle: 'CanvasText' });
  });

  it('fills rounded bars in CanvasText', async () => {
    forcedColors(true);
    const { ctx, fills } = recordingCtx();
    await mountWaveform((w) => {
      w.length = 8;
      w.barWidth = 2;
      w.barGap = 2;
      w.roundedBars = true;
    }, ctx);
    expect(fills).toEqual([{ op: 'fill', fillStyle: 'CanvasText' }]);
  });

  it('draws segments in CanvasText', async () => {
    forcedColors(true);
    const { ctx, fills } = recordingCtx();
    await mountWaveform((w) => {
      w.length = 4;
      w.segments = [{ peakStart: 0, peakEnd: 4, pixelStart: 0, pixelEnd: 4 }];
    }, ctx);
    expect(fills.length).toBeGreaterThan(0);
    for (const fill of fills) expect(fill.fillStyle).toBe('CanvasText');
  });

  it('keeps --daw-wave-color without forced colours', async () => {
    forcedColors(false);
    const { ctx, fills } = recordingCtx();
    await mountWaveform((w) => {
      w.length = 4;
    }, ctx);
    expect(fills.length).toBeGreaterThan(0);
    for (const fill of fills) expect(fill.fillStyle).toBe('#c49a6c');
  });

  it('redraws every bar when forced colours turn on and off', async () => {
    const setForced = forcedColors(false);
    const { ctx, fills } = recordingCtx();
    const wf = await mountWaveform((w) => {
      w.length = 4;
    }, ctx);
    const bars = fills.length;
    expect(bars).toBe(4);

    setForced(true);
    await wf.updateComplete;
    flushRaf();
    expect(fills.slice(bars)).toEqual(
      Array(bars).fill({ op: 'fillRect', fillStyle: 'CanvasText' })
    );

    setForced(false);
    await wf.updateComplete;
    flushRaf();
    expect(fills.slice(2 * bars)).toEqual(
      Array(bars).fill({ op: 'fillRect', fillStyle: '#c49a6c' })
    );
  });
});
