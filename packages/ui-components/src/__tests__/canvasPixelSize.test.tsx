// #998: the canvases are drawn at the exact device pixel ratio (1.25 at a 125 %
// display scale), and a canvas's size in device pixels is a whole number. A
// fractional size is truncated by the browser (the last 1 px chunk of a clip is
// 1.25 device pixels at 1.25; a 101 px height is 126.25), so each component
// rounds the product. The drawing takes its CSS size from the layout, not from
// `canvas.width / ratio`, and is scaled to fill the rounded bitmap.
import React from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render as rtlRender, cleanup } from '@testing-library/react';
import { ThemeProvider } from 'styled-components';
import type { MidiNoteData } from '@waveform-playlist/core';
import { Channel } from '../components/Channel';
import { PianoRollChannel } from '../components/PianoRollChannel';
import { SpectrogramChannel } from '../components/SpectrogramChannel';
import { SpectrogramLabels } from '../components/SpectrogramLabels';
import { StyledTimeScale } from '../components/TimeScale';
import { defaultTheme } from '../wfpl-theme';
import { WaveformViewInfoContext, useWaveformViewInfo } from '../contexts/WaveformViewInfo';

const Themed: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <ThemeProvider theme={defaultTheme}>{children}</ThemeProvider>
);
const render = (ui: React.ReactElement) => rtlRender(ui, { wrapper: Themed });

function setDevicePixelRatio(value: number) {
  Object.defineProperty(window, 'devicePixelRatio', { value, configurable: true });
}

/** Calls per canvas, keyed by the canvas's data-index (or -1). */
let fillRects: Map<number, Array<[number, number, number, number]>>;
let scales: Map<number, Array<[number, number]>>;
let rects: Map<number, Array<[number, number, number, number]>>;
let roundRects: Map<number, number>;

function push<T>(map: Map<number, T[]>, index: number, value: T) {
  map.set(index, [...(map.get(index) ?? []), value]);
}

type Prototype = { transferControlToOffscreen?: () => unknown };

beforeEach(() => {
  fillRects = new Map();
  scales = new Map();
  rects = new Map();
  roundRects = new Map();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (
    this: HTMLCanvasElement
  ) {
    const index = this.dataset.index == null ? -1 : Number(this.dataset.index);
    return {
      resetTransform() {},
      scale(x: number, y: number) {
        push(scales, index, [x, y]);
      },
      beginPath() {},
      fill() {},
      clearRect() {},
      moveTo() {},
      lineTo() {},
      arc() {},
      arcTo() {},
      closePath() {},
      rect(x: number, y: number, w: number, h: number) {
        push(rects, index, [x, y, w, h]);
      },
      roundRect() {
        roundRects.set(index, (roundRects.get(index) ?? 0) + 1);
      },
      fillText() {},
      measureText: () => ({ width: 20 }),
      createLinearGradient: () => ({ addColorStop() {} }),
      fillRect(x: number, y: number, w: number, h: number) {
        push(fillRects, index, [x, y, w, h]);
      },
    } as unknown as CanvasRenderingContext2D;
  } as unknown as HTMLCanvasElement['getContext']);
  // jsdom has no transferControlToOffscreen.
  (HTMLCanvasElement.prototype as unknown as Prototype).transferControlToOffscreen = () => ({});
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  delete (HTMLCanvasElement.prototype as unknown as Prototype).transferControlToOffscreen;
  setDevicePixelRatio(1);
});

/** The width and height attributes as written, so a fraction is not hidden by parsing. */
function sizeAttributes(container: HTMLElement): Array<[string | null, string | null]> {
  return Array.from(container.querySelectorAll('canvas')).map((c) => [
    c.getAttribute('width'),
    c.getAttribute('height'),
  ]);
}

// 1001 px: a 1000 px chunk and a 1 px chunk. 101 px high.
const LENGTH = 1001;
const HEIGHT = 101;

describe('canvas sizes in device pixels are whole numbers (#998)', () => {
  it('Channel rounds width and height', () => {
    const data = new Int8Array(LENGTH * 2);
    const { container } = render(
      <Channel
        index={0}
        data={data}
        bits={8}
        length={LENGTH}
        waveHeight={HEIGHT}
        devicePixelRatio={1.25}
      />
    );
    // 1000 × 1.25 = 1250, 1 × 1.25 = 1.25 → 1, 101 × 1.25 = 126.25 → 126
    expect(sizeAttributes(container)).toEqual([
      ['1250', '126'],
      ['1', '126'],
    ]);
  });

  it('PianoRollChannel rounds width and height', () => {
    const notes: MidiNoteData[] = [{ midi: 60, name: 'C4', time: 0, duration: 1, velocity: 1 }];
    const { container } = render(
      <PianoRollChannel
        index={0}
        midiNotes={notes}
        length={LENGTH}
        waveHeight={HEIGHT}
        devicePixelRatio={1.5}
        samplesPerPixel={1000}
        sampleRate={48000}
        clipOffsetSeconds={0}
      />
    );
    // 1 × 1.5 = 1.5 → 2, 101 × 1.5 = 151.5 → 152
    expect(sizeAttributes(container)).toEqual([
      ['1500', '152'],
      ['2', '152'],
    ]);
  });

  it('SpectrogramChannel rounds width and height', () => {
    const { container } = render(
      <SpectrogramChannel
        index={0}
        length={LENGTH}
        waveHeight={HEIGHT}
        devicePixelRatio={1.25}
        clipId="clip"
        onCanvasRegister={() => {}}
        onCanvasUnregister={() => {}}
      />
    );
    expect(sizeAttributes(container)).toEqual([
      ['1250', '126'],
      ['1', '126'],
    ]);
  });

  it('SpectrogramLabels rounds width and height', () => {
    // 1.1: the 72 px labels are 79.2 device px (rounding up would give 80), the
    // 101 px height 111.1.
    setDevicePixelRatio(1.1);
    const { container } = render(
      <SpectrogramLabels
        waveHeight={HEIGHT}
        numChannels={1}
        frequencyScaleFn={(f, min, max) => (f - min) / (max - min)}
        minFrequency={0}
        maxFrequency={20000}
      />
    );
    expect(sizeAttributes(container)).toEqual([['79', '111']]);
    // The drawing fills the rounded bitmap: 79 / 72 by 111 / 101.
    expect(scales.get(-1)).toEqual([[79 / 72, 111 / 101]]);
  });

  describe('TimeScale', () => {
    let viewInfo: ReturnType<typeof useWaveformViewInfo>;
    const Capture: React.FC = () => {
      viewInfo = useWaveformViewInfo();
      return null;
    };
    beforeEach(() => {
      rtlRender(<Capture />);
      cleanup();
    });

    // Every tick for every chunk: the chunk draws only those inside its CSS width.
    const scale = (pixels: number[]) => (
      <WaveformViewInfoContext value={{ ...viewInfo, timeScaleHeight: 15 }}>
        <StyledTimeScale
          widthX={LENGTH}
          chunkTicks={() => pixels.map((pixel) => ({ pixel, type: 'major' as const }))}
          renderChunkLabels={() => null}
        />
      </WaveformViewInfoContext>
    );

    it('rounds width and height', () => {
      setDevicePixelRatio(1.5);
      const { container } = render(scale([0]));
      // 15 × 1.5 = 22.5 → 23
      expect(sizeAttributes(container)).toEqual([
        ['1500', '23'],
        ['2', '23'],
      ]);
      // The drawing fills the rounded bitmap: 2 / 1 by 23 / 15.
      expect(scales.get(1)).toEqual([[2, 23 / 15]]);
    });

    it('a chunk draws the ticks of its CSS width, not of a rounded-up canvas', () => {
      // The last chunk is 1 CSS px wide (1000..1001); rounded up it is 2 device
      // px at 1.5, which divided by 1.5 would reach past pixel 1001.
      setDevicePixelRatio(1.5);
      render(scale([1000, 1001]));
      // The full-height ticks (the middle line is 1 px high).
      const ticks = fillRects.get(1)?.filter(([, , , h]) => h === 15);
      expect(ticks?.map(([x]) => x)).toEqual([0]);
    });
  });
});

describe('a drawing fills the rounded bitmap (#998)', () => {
  // At 1.5 the last 1 px chunk is 2 device px and the 101 px height 152: the
  // drawing is scaled by 2 and 152 / 101, not by 1.5, or its last column and
  // row are half drawn, with the background showing through.
  const LAST: [number, number] = [2, 152 / 101];

  it('Channel', () => {
    render(
      <Channel
        index={0}
        data={new Int8Array(LENGTH * 2).fill(50)}
        bits={8}
        length={LENGTH}
        waveHeight={HEIGHT}
        devicePixelRatio={1.5}
      />
    );
    expect(scales.get(1)).toEqual([LAST]);
  });

  it('Channel: the inverted rounded-bar complement covers the CSS width of the chunk', () => {
    render(
      <Channel
        index={0}
        data={new Int8Array(LENGTH * 2).fill(50)}
        bits={8}
        length={LENGTH}
        waveHeight={HEIGHT}
        devicePixelRatio={1.5}
        roundedBars
        drawMode="inverted"
      />
    );
    // The first rect of each chunk is the complement: its CSS size, not the
    // bitmap's size over the ratio (2 / 1.5 = 1.33 px for the last chunk).
    expect(rects.get(0)?.[0]).toEqual([0, 0, 1000, HEIGHT]);
    expect(rects.get(1)?.[0]).toEqual([0, 0, 1, HEIGHT]);
  });

  it('PianoRollChannel', () => {
    render(
      <PianoRollChannel
        index={0}
        midiNotes={[{ midi: 60, name: 'C4', time: 0, duration: 30, velocity: 1 }]}
        length={LENGTH}
        waveHeight={HEIGHT}
        devicePixelRatio={1.5}
        samplesPerPixel={1024}
        sampleRate={48000}
        clipOffsetSeconds={0}
      />
    );
    expect(scales.get(1)).toEqual([LAST]);
  });

  it('PianoRollChannel draws the notes of its CSS width, not of a rounded-up canvas', () => {
    // 1 px = 1024 / 48000 s. A note starting at pixel 1001.2 is past the
    // clip's 1001 px: the last chunk (1000..1001) must not draw it. Rounded up
    // to 2 device px at 1.5, `canvas.width / ratio` would reach pixel 1001.33.
    const secondsPerPixel = 1024 / 48000;
    render(
      <PianoRollChannel
        index={0}
        midiNotes={[
          { midi: 60, name: 'C4', time: 1001.2 * secondsPerPixel, duration: 0.01, velocity: 1 },
        ]}
        length={LENGTH}
        waveHeight={HEIGHT}
        devicePixelRatio={1.5}
        samplesPerPixel={1024}
        sampleRate={48000}
        clipOffsetSeconds={0}
      />
    );
    expect(roundRects.get(1)).toBeUndefined();
  });
});
