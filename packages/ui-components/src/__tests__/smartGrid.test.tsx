// SmartGrid draws a line at each of the ruler's tick pixels (the ticks come
// from the hook SmartScale uses) and, in beats mode, stripes every other beat.
import React from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render as rtlRender, cleanup, renderHook } from '@testing-library/react';
import { ThemeProvider } from 'styled-components';
import {
  FORCED_GRID_MINOR_DASH,
  FORCED_SYSTEM_COLORS,
  MAX_CANVAS_WIDTH,
  PPQN,
  beatStripeRanges,
  computeMusicalTicks,
  computeTimeTicks,
  secondsToPixels,
  ticksToSamples,
} from '@waveform-playlist/core';

let visibleChunks: number[] = [0];
vi.mock('../contexts/ScrollViewport', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../contexts/ScrollViewport')>()),
  useVisibleChunkIndices: () => visibleChunks,
}));

import { SmartGrid } from '../components/SmartGrid';
import { useRulerChunkTicks } from '../hooks/useRulerChunkTicks';
import { defaultTheme, type WaveformTheme } from '../wfpl-theme';
import { WaveformViewInfoContext, type WaveformViewInfo } from '../contexts/WaveformViewInfo';
import { BeatsAndBarsProvider } from '../contexts/BeatsAndBars';
import { forcedColors, removeMatchMedia } from './helpers/forcedColors';

interface Stroke {
  style: unknown;
  dash: number[];
  xs: number[];
}
interface ChunkLog {
  clears: number;
  strokes: Stroke[];
  fills: Array<{ rect: [number, number, number, number]; style: unknown }>;
}
let log: Map<number, ChunkLog>;

function chunkLog(canvas: HTMLCanvasElement): ChunkLog {
  const index = Number(canvas.dataset.index);
  let entry = log.get(index);
  if (!entry) {
    entry = { clears: 0, strokes: [], fills: [] };
    log.set(index, entry);
  }
  return entry;
}

beforeEach(() => {
  log = new Map();
  visibleChunks = [0];
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (
    this: HTMLCanvasElement
  ) {
    const entry = chunkLog(this);
    const state = { fillStyle: '' as unknown, strokeStyle: '' as unknown, lineWidth: 1 };
    let dash: number[] = [];
    let xs: number[] = [];
    return Object.assign(state, {
      resetTransform() {},
      scale() {},
      clearRect() {
        entry.clears++;
      },
      setLineDash(d: number[]) {
        dash = d;
      },
      beginPath() {
        xs = [];
      },
      moveTo(x: number) {
        xs.push(x);
      },
      lineTo() {},
      stroke() {
        entry.strokes.push({ style: state.strokeStyle, dash, xs });
      },
      fillRect(x: number, y: number, w: number, h: number) {
        entry.fills.push({ rect: [x, y, w, h], style: state.fillStyle });
      },
    }) as unknown as CanvasRenderingContext2D;
  } as unknown as HTMLCanvasElement['getContext']);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  removeMatchMedia();
});

const baseInfo: WaveformViewInfo = {
  sampleRate: 48000,
  samplesPerPixel: 1000,
  waveHeight: 80,
  timeScaleHeight: 15,
  barWidth: 1,
  barGap: 0,
  roundedBars: false,
  progressBarWidth: 1,
};

interface MountOptions {
  info?: Partial<WaveformViewInfo>;
  durationMs?: number;
  width?: number;
  height?: number;
  beats?: { bpm: number } | null;
  theme?: WaveformTheme;
}

function ui({
  info,
  durationMs = 20000,
  width,
  height = 100,
  beats = null,
  theme = defaultTheme,
}: MountOptions = {}) {
  const v = { ...baseInfo, ...info };
  const w =
    width ?? Math.floor(secondsToPixels(durationMs / 1000, v.samplesPerPixel, v.sampleRate));
  const grid = <SmartGrid durationMs={durationMs} width={w} height={height} />;
  return (
    <ThemeProvider theme={theme}>
      <WaveformViewInfoContext value={v}>
        {beats ? (
          <BeatsAndBarsProvider bpm={beats.bpm} timeSignature={[4, 4]} scaleMode="beats">
            {grid}
          </BeatsAndBarsProvider>
        ) : (
          grid
        )}
      </WaveformViewInfoContext>
    </ThemeProvider>
  );
}

const render = (opts?: MountOptions) => rtlRender(ui(opts));
const allXs = (chunk: number) =>
  log
    .get(chunk)!
    .strokes.flatMap((s) => s.xs)
    .sort((a, b) => a - b);

describe('SmartGrid', () => {
  it('draws a line at each SmartScale tick pixel in time mode, no stripes', () => {
    render();
    const ticks = computeTimeTicks({
      samplesPerPixel: 1000,
      sampleRate: 48000,
      width: 960,
      startPixel: 0,
      endPixel: 960,
      labelCharWidth: 7.5,
    });
    expect(ticks.length).toBeGreaterThan(0);
    expect(allXs(0)).toEqual(ticks.map((t) => t.pixel + 0.5).sort((a, b) => a - b));
    expect(log.get(0)!.fills).toEqual([]);
  });

  it('draws the beats ticks and every-other-beat stripes in beats mode', () => {
    render({ beats: { bpm: 120 } });
    const pixelOf = (tick: number) => Math.floor(ticksToSamples(tick, 120, 48000) / 1000);
    const ticksPerPixel = (1000 * 120 * PPQN) / (60 * 48000);
    const meterEntries = [{ tick: 0, numerator: 4, denominator: 4 }];
    const ticks = computeMusicalTicks({
      meterEntries,
      ticksPerPixel,
      startPixel: 0,
      endPixel: 960,
      ppqn: PPQN,
      pixelOf,
      labelCharWidth: 7.5,
    }).ticks;
    expect(allXs(0)).toEqual(ticks.map((t) => t.pixel + 0.5).sort((a, b) => a - b));
    const stripes = beatStripeRanges({
      meterEntries,
      ticksPerPixel,
      ppqn: PPQN,
      startPixel: 0,
      endPixel: 960,
      pixelOf,
    });
    expect(stripes.length).toBeGreaterThan(0);
    expect(log.get(0)!.fills.map((f) => f.rect)).toEqual(
      stripes.map((s) => [s.start, 0, s.end - s.start, 100])
    );
  });

  it('draws nothing without a tempo', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    render({ beats: { bpm: 0 } });
    warn.mockRestore();
    expect(log.get(0)?.strokes ?? []).toEqual([]);
    expect(log.get(0)?.fills ?? []).toEqual([]);
  });

  it('far zoomed out: no stripes, finite lines, no throw', () => {
    render({ info: { samplesPerPixel: 1e7 }, durationMs: 3_600_000, beats: { bpm: 120 } });
    expect(allXs(0).length).toBeGreaterThan(0);
    expect(log.get(0)?.fills ?? []).toEqual([]);
    for (const x of allXs(0)) expect(Number.isFinite(x)).toBe(true);
  });

  it('a stripe across a chunk edge is cut at it in both chunks', () => {
    visibleChunks = [0, 1];
    // 100 bpm at 1000 samples per pixel: a beat is 28.8 px, and the even beat 34
    // runs from pixel 979 to 1008, across the edge at 1000.
    render({ beats: { bpm: 100 }, durationMs: 60_000 });
    const edge = MAX_CANVAS_WIDTH;
    const fills0 = log.get(0)!.fills;
    const last = fills0[fills0.length - 1].rect;
    expect(last[0] + last[2]).toBe(edge);
    expect(log.get(1)!.fills[0].rect[0]).toBe(0);
    expect(log.get(1)!.fills[0].rect[2]).toBe(8);
  });

  it('draws no line at or past a width shorter than the ticks', () => {
    render({ durationMs: 20000, width: 900 });
    const ticks = computeTimeTicks({
      samplesPerPixel: 1000,
      sampleRate: 48000,
      width: 960,
      startPixel: 0,
      endPixel: 960,
      labelCharWidth: 7.5,
    }).filter((t) => t.pixel < 900);
    const xs = allXs(0);
    expect(xs.length).toBeGreaterThan(0);
    expect(xs.every((x) => x < 900)).toBe(true);
    expect(xs).toEqual(ticks.map((t) => t.pixel + 0.5).sort((a, b) => a - b));
  });

  it('label width does not move the ticks', () => {
    for (const beats of [null, { bpm: 120 }]) {
      const results = [3, 7.5, 30].map((labelWidth) => {
        const wrapper = ({ children }: { children: React.ReactNode }) => (
          <WaveformViewInfoContext value={baseInfo}>
            {beats ? (
              <BeatsAndBarsProvider bpm={beats.bpm} timeSignature={[4, 4]} scaleMode="beats">
                {children}
              </BeatsAndBarsProvider>
            ) : (
              children
            )}
          </WaveformViewInfoContext>
        );
        const { result } = renderHook(() => useRulerChunkTicks(960, labelWidth), { wrapper });
        return result.current.chunkTicks(0).map((t) => [t.pixel, t.type]);
      });
      expect(results[0].length).toBeGreaterThan(0);
      expect(results[1]).toEqual(results[0]);
      expect(results[2]).toEqual(results[0]);
    }
  });

  it('the canvas is never wider than width', () => {
    // 20.0208 s at 48 px/s is 961 px; the caller's timeline is 960.
    const durationMs = 20_021;
    expect(secondsToPixels(durationMs / 1000, 1000, 48000)).toBeGreaterThan(960);
    const { container } = render({ durationMs, width: 960 });
    const canvas = container.querySelector('canvas')!;
    expect(canvas.style.left).toBe('0px');
    expect(canvas.style.width).toBe('960px');
    expect((container.querySelector('[data-waveform-grid]') as HTMLElement).style.width).toBe(
      '960px'
    );
  });

  it('ends at width on the last of several chunks', () => {
    const width = MAX_CANVAS_WIDTH + 100;
    visibleChunks = [0, 1];
    const { container } = render({ durationMs: 1_000_000, width });
    const last = container.querySelector('canvas[data-index="1"]') as HTMLCanvasElement;
    expect(last.style.left).toBe(`${MAX_CANVAS_WIDTH}px`);
    expect(last.style.width).toBe('100px');
  });

  it('falls back to the default theme for missing keys', () => {
    const {
      gridMajorLineColor: _major,
      gridMinorLineColor: _minor,
      gridHighlightColor: _highlight,
      ...rest
    } = defaultTheme;
    render({ theme: { ...rest, gridMajorLineColor: 'red' } });
    const styles = log.get(0)!.strokes.map((s) => s.style);
    expect(styles).toContain('red');
    expect(styles).toContain(defaultTheme.gridMinorLineColor);
  });

  it('forced colours: GrayText lines, minor dashed, no stripes', () => {
    forcedColors(true);
    render({ beats: { bpm: 120 } });
    const { strokes, fills } = log.get(0)!;
    expect(fills).toEqual([]);
    expect(strokes.length).toBe(2);
    for (const s of strokes) expect(s.style).toBe(FORCED_SYSTEM_COLORS.gridLine);
    expect(strokes.some((s) => s.dash.length === 0)).toBe(true);
    expect(strokes.some((s) => s.dash.join() === [...FORCED_GRID_MINOR_DASH].join())).toBe(true);
  });

  it('redraws a chunk only when an input changes', () => {
    const { rerender } = rtlRender(ui());
    expect(log.get(0)!.clears).toBe(1);
    // A new array: the layout effect's deps change, so only the stamp skips the redraw.
    visibleChunks = [0];
    rerender(ui());
    expect(log.get(0)!.clears).toBe(1);
    rerender(ui({ height: 120 }));
    expect(log.get(0)!.clears).toBe(2);
  });

  it('is hidden from assistive technology', () => {
    const { container } = render();
    const wrapper = container.querySelector('[data-waveform-grid]')!;
    expect(wrapper.getAttribute('aria-hidden')).toBe('true');
  });

  it('renders no canvases without a height or a width', () => {
    for (const opts of [{ height: 0 }, { width: 0 }]) {
      const { container, unmount } = render(opts);
      expect(container.querySelector('[data-waveform-grid]')).not.toBeNull();
      expect(container.querySelectorAll('canvas').length).toBe(0);
      unmount();
    }
  });
});
