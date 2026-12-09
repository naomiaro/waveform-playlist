// SmartGrid draws a 1 px line element at each of the ruler's tick pixels (the
// ticks come from the hook SmartScale uses) and, in beats mode, a stripe
// element on every other beat.
import React from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render as rtlRender, cleanup, renderHook, act } from '@testing-library/react';
import { ThemeProvider } from 'styled-components';
import {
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

// Counts the tick computations, to see when the grid rebuilds its lines.
vi.mock('@waveform-playlist/core', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@waveform-playlist/core')>();
  return {
    ...actual,
    computeTimeTicks: vi.fn(actual.computeTimeTicks),
  };
});

import { SmartGrid } from '../components/SmartGrid';
import { useRulerChunkTicks } from '../hooks/useRulerChunkTicks';
import { defaultTheme, type WaveformTheme } from '../wfpl-theme';
import { WaveformViewInfoContext, type WaveformViewInfo } from '../contexts/WaveformViewInfo';
import { BeatsAndBarsProvider } from '../contexts/BeatsAndBars';

const timeTicksSpy = vi.mocked(computeTimeTicks);

const observers: Array<{ callback: () => void; targets: Element[] }> = [];
class RecordingResizeObserver {
  private entry: { callback: () => void; targets: Element[] };
  constructor(callback: () => void) {
    this.entry = { callback, targets: [] };
    observers.push(this.entry);
  }
  observe(target: Element) {
    this.entry.targets.push(target);
  }
  disconnect() {
    this.entry.targets = [];
  }
  unobserve() {}
}

beforeEach(() => {
  visibleChunks = [0];
  vi.stubGlobal('ResizeObserver', RecordingResizeObserver);
});

afterEach(() => {
  cleanup();
  document.documentElement.style.fontSize = '';
  observers.length = 0;
  vi.unstubAllGlobals();
  timeTicksSpy.mockClear();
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
  beats?: { bpm: number; scaleMode?: 'beats' | 'temporal' } | null;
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
          <BeatsAndBarsProvider
            bpm={beats.bpm}
            timeSignature={[4, 4]}
            scaleMode={beats.scaleMode ?? 'beats'}
          >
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

const px = (el: Element, prop: 'left' | 'width') => parseFloat((el as HTMLElement).style[prop]);

/** The timeline pixel and kind of every line, in DOM order. */
function lines(container: HTMLElement): Array<[number, string]> {
  return [...container.querySelectorAll('[data-grid-chunk]')].flatMap((chunk) =>
    [...chunk.querySelectorAll('[data-grid-line]')].map((line): [number, string] => [
      px(chunk, 'left') + px(line, 'left'),
      line.getAttribute('data-grid-line')!,
    ])
  );
}

/** Every stripe as `[start, end]` timeline pixels, in DOM order. */
function stripes(container: HTMLElement): Array<[number, number]> {
  return [...container.querySelectorAll('[data-grid-chunk]')].flatMap((chunk) =>
    [...chunk.querySelectorAll('[data-grid-stripe]')].map((s): [number, number] => {
      const start = px(chunk, 'left') + px(s, 'left');
      return [start, start + px(s, 'width')];
    })
  );
}

const kindOf = (type: string) => (type === 'major' ? 'major' : 'minor');

/** The CSS text of every `@media (forced-colors: active)` block styled-components wrote. */
function forcedColorsCss(): string {
  const css = [...document.querySelectorAll('style')].map((s) => s.textContent ?? '').join('\n');
  const blocks = css.match(/@media \(forced-colors: active\)\s*\{(?:[^{}]*\{[^{}]*\})*\s*\}/g);
  return (blocks ?? []).join('\n').replace(/\s+/g, ' ');
}

describe('SmartGrid', () => {
  it('draws a line at each SmartScale tick pixel in time mode, major and minor, no stripes', () => {
    const { container } = render();
    const ticks = computeTimeTicks({
      samplesPerPixel: 1000,
      sampleRate: 48000,
      width: 960,
      startPixel: 0,
      endPixel: 960,
      labelCharWidth: 7.5,
    });
    expect(ticks.some((t) => t.type === 'major')).toBe(true);
    expect(ticks.some((t) => t.type !== 'major')).toBe(true);
    expect(lines(container)).toEqual(ticks.map((t) => [t.pixel, kindOf(t.type)]));
    expect(stripes(container)).toEqual([]);
  });

  it('draws the beats ticks and every-other-beat stripes in beats mode', () => {
    const { container } = render({ beats: { bpm: 120 } });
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
    expect(lines(container)).toEqual(ticks.map((t) => [t.pixel, kindOf(t.type)]));
    const expected = beatStripeRanges({
      meterEntries,
      ticksPerPixel,
      ppqn: PPQN,
      startPixel: 0,
      endPixel: 960,
      pixelOf,
    });
    expect(expected.length).toBeGreaterThan(0);
    expect(stripes(container)).toEqual(expected.map((s) => [s.start, s.end]));
  });

  it("the lines are the ruler's ticks at any ruler label width, in both modes", () => {
    for (const beats of [null, { bpm: 120 }]) {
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
      // SmartScale with an app's label width of 11 px.
      const { result } = renderHook(() => useRulerChunkTicks(960, 11), { wrapper });
      const ruler = result.current.chunkTicks(0).map((t) => [t.pixel, kindOf(t.type)]);
      const { container, unmount } = render({ beats });
      expect(ruler.length).toBeGreaterThan(0);
      expect(lines(container)).toEqual(ruler);
      unmount();
    }
  });

  it('draws time-mode lines and no stripes under a beats provider with a tempo in time mode', () => {
    const { container } = render({ beats: { bpm: 120, scaleMode: 'temporal' } });
    const ticks = computeTimeTicks({
      samplesPerPixel: 1000,
      sampleRate: 48000,
      width: 960,
      startPixel: 0,
      endPixel: 960,
      labelCharWidth: 7.5,
    });
    expect(lines(container)).toEqual(ticks.map((t) => [t.pixel, kindOf(t.type)]));
    expect(stripes(container)).toEqual([]);
  });

  it('draws nothing without a tempo', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { container } = render({ beats: { bpm: 0 } });
    warn.mockRestore();
    expect(container.querySelector('[data-waveform-grid]')).not.toBeNull();
    expect(lines(container)).toEqual([]);
    expect(stripes(container)).toEqual([]);
  });

  it('far zoomed out: no stripes, finite lines, no throw', () => {
    const { container } = render({
      info: { samplesPerPixel: 1e7 },
      durationMs: 3_600_000,
      beats: { bpm: 120 },
    });
    const all = lines(container);
    expect(all.length).toBeGreaterThan(0);
    for (const [pixel] of all) expect(Number.isFinite(pixel)).toBe(true);
    expect(stripes(container)).toEqual([]);
  });

  it('a stripe across a chunk edge is cut at it in both chunks', () => {
    visibleChunks = [0, 1];
    // 100 bpm at 1000 samples per pixel: a beat is 28.8 px, and the even beat 34
    // runs from pixel 979 to 1008, across the edge at 1000.
    const { container } = render({ beats: { bpm: 100 }, durationMs: 60_000 });
    const chunk0 = container.querySelector('[data-grid-chunk="0"]')!;
    const chunk1 = container.querySelector('[data-grid-chunk="1"]')!;
    const last0 = [...chunk0.querySelectorAll('[data-grid-stripe]')].pop()!;
    expect(px(last0, 'left') + px(last0, 'width')).toBe(MAX_CANVAS_WIDTH);
    const first1 = chunk1.querySelector('[data-grid-stripe]')!;
    expect(px(first1, 'left')).toBe(0);
    expect(px(first1, 'width')).toBe(8);
  });

  it('draws no line at or past a width shorter than the ticks', () => {
    const { container } = render({ durationMs: 20000, width: 900 });
    const ticks = computeTimeTicks({
      samplesPerPixel: 1000,
      sampleRate: 48000,
      width: 960,
      startPixel: 0,
      endPixel: 960,
      labelCharWidth: 7.5,
    }).filter((t) => t.pixel < 900);
    const all = lines(container);
    expect(all.length).toBeGreaterThan(0);
    expect(all.every(([pixel]) => pixel < 900)).toBe(true);
    expect(all).toEqual(ticks.map((t) => [t.pixel, kindOf(t.type)]));
  });

  it('the box and its chunk are never wider than width', () => {
    // 20.0208 s at 48 px/s is 961 px; the caller's timeline is 960.
    const durationMs = 20_021;
    expect(secondsToPixels(durationMs / 1000, 1000, 48000)).toBeGreaterThan(960);
    const { container } = render({ durationMs, width: 960 });
    const chunk = container.querySelector('[data-grid-chunk]')!;
    expect(px(chunk, 'left')).toBe(0);
    expect(px(chunk, 'width')).toBe(960);
    expect((container.querySelector('[data-waveform-grid]') as HTMLElement).style.width).toBe(
      '960px'
    );
  });

  it('ends at width on the last of several chunks, each chunk at its own left', () => {
    const width = MAX_CANVAS_WIDTH + 100;
    visibleChunks = [0, 1];
    const { container } = render({ durationMs: 1_000_000, width });
    const last = container.querySelector('[data-grid-chunk="1"]')!;
    expect(px(last, 'left')).toBe(MAX_CANVAS_WIDTH);
    expect(px(last, 'width')).toBe(100);
    const inLast = [...last.querySelectorAll('[data-grid-line]')];
    expect(inLast.length).toBeGreaterThan(0);
    for (const line of inLast) {
      expect(px(line, 'left')).toBeGreaterThanOrEqual(0);
      expect(px(line, 'left')).toBeLessThan(100);
    }
  });

  it('only the visible chunks are rendered', () => {
    visibleChunks = [2];
    const { container } = render({ durationMs: 1_000_000, width: 5 * MAX_CANVAS_WIDTH });
    const chunks = [...container.querySelectorAll('[data-grid-chunk]')];
    expect(chunks.map((c) => c.getAttribute('data-grid-chunk'))).toEqual(['2']);
    const all = lines(container);
    expect(all.length).toBeGreaterThan(0);
    expect(all.every(([p]) => p >= 2000 && p < 3000)).toBe(true);
  });

  it('colours the lines from the theme, falling back to the default theme for missing keys', () => {
    const {
      gridMajorLineColor: _major,
      gridMinorLineColor: _minor,
      gridHighlightColor: _highlight,
      ...rest
    } = defaultTheme;
    const { container } = render({ theme: { ...rest, gridMajorLineColor: 'rgb(255, 0, 0)' } });
    const major = getComputedStyle(container.querySelector('[data-grid-line="major"]')!);
    const minor = getComputedStyle(container.querySelector('[data-grid-line="minor"]')!);
    expect(major.borderLeftColor).toBe('rgb(255, 0, 0)');
    const expectedMinor = document.createElement('div');
    expectedMinor.style.color = defaultTheme.gridMinorLineColor!;
    expect(minor.borderLeftColor).toBe(expectedMinor.style.color);
    expect(minor.borderLeftStyle).toBe('solid');
    expect(minor.borderLeftWidth).toBe('1px');
    expect(major.borderLeftWidth).toBe('1px');
  });

  it('keeps the colours out of inline styles, where they would beat the forced-colours rule', () => {
    const { container } = render({ beats: { bpm: 120 } });
    const els = container.querySelectorAll('[data-grid-line], [data-grid-stripe]');
    expect(els.length).toBeGreaterThan(0);
    for (const el of els) {
      expect(el.getAttribute('style') ?? '').not.toMatch(/color|border|background/);
    }
  });

  it('forced colours: GrayText lines, minor dashed, major solid, no stripes', () => {
    render({ beats: { bpm: 120 } });
    const css = forcedColorsCss();
    expect(css).toMatch(/forced-color-adjust: ?none/);
    expect(css).toMatch(
      new RegExp(
        `\\[data-grid-line\\] ?\\{ ?border-left: ?1px dashed ${FORCED_SYSTEM_COLORS.gridLine}`
      )
    );
    expect(css).toMatch(
      new RegExp(
        `\\[data-grid-line='major'\\] ?\\{ ?border-left: ?1px solid ${FORCED_SYSTEM_COLORS.gridLine}`
      )
    );
    expect(css).toMatch(/\[data-grid-stripe\] ?\{ ?display: ?none/);
  });

  it('a re-render with the same inputs, or a scroll that adds a chunk, rebuilds no chunk', () => {
    const { container, rerender } = rtlRender(ui({ durationMs: 60_000 }));
    expect(timeTicksSpy).toHaveBeenCalledTimes(1);
    const firstLine = container.querySelector('[data-grid-chunk="0"] [data-grid-line]');
    // A new array of the same chunks.
    visibleChunks = [0];
    rerender(ui({ durationMs: 60_000 }));
    expect(timeTicksSpy).toHaveBeenCalledTimes(1);
    // A scroll that brings chunk 1 in computes chunk 1 only.
    visibleChunks = [0, 1];
    rerender(ui({ durationMs: 60_000 }));
    expect(timeTicksSpy).toHaveBeenCalledTimes(2);
    expect(container.querySelector('[data-grid-chunk="0"] [data-grid-line]')).toBe(firstLine);
    // A new zoom does rebuild.
    rerender(ui({ durationMs: 60_000, info: { samplesPerPixel: 500 } }));
    expect(timeTicksSpy.mock.calls.length).toBeGreaterThan(2);
  });

  it('a root font-size change neither moves a line nor rebuilds the lines', () => {
    document.documentElement.style.fontSize = '16px';
    const { container } = render();
    const before = lines(container);
    expect(before.length).toBeGreaterThan(0);
    const calls = timeTicksSpy.mock.calls.length;
    document.documentElement.style.fontSize = '32px';
    act(() => {
      for (const { callback, targets } of observers) if (targets.length > 0) callback();
    });
    expect(timeTicksSpy.mock.calls.length).toBe(calls);
    expect(lines(container)).toEqual(before);
  });

  it('is hidden from assistive technology and lets the pointer through', () => {
    const { container } = render();
    const root = container.querySelector('[data-waveform-grid]')!;
    expect(root.getAttribute('aria-hidden')).toBe('true');
    expect(getComputedStyle(root).pointerEvents).toBe('none');
  });

  it('renders no chunks without a height or a width', () => {
    for (const opts of [{ height: 0 }, { width: 0 }]) {
      const { container, unmount } = render(opts);
      expect(container.querySelector('[data-waveform-grid]')).not.toBeNull();
      expect(container.querySelectorAll('[data-grid-chunk]').length).toBe(0);
      unmount();
    }
  });
});
