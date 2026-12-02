// #998: the canvases are drawn at the exact device pixel ratio (1.25 at a 125 %
// display scale), and a canvas's size in device pixels is a whole number. A
// fractional `width` attribute is truncated by the browser (1001 × 1.25 =
// 1251.25 became 1251), so each component rounds the product, and the drawing
// takes its CSS size from the layout, not from `canvas.width / ratio`.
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

/** fillRect calls per canvas, keyed by the canvas's data-index (or -1). */
let fillRects: Map<number, Array<[number, number, number, number]>>;

type Prototype = { transferControlToOffscreen?: () => unknown };

beforeEach(() => {
  fillRects = new Map();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (
    this: HTMLCanvasElement
  ) {
    const index = this.dataset.index == null ? -1 : Number(this.dataset.index);
    const rects = fillRects.get(index) ?? [];
    fillRects.set(index, rects);
    return {
      resetTransform() {},
      scale() {},
      beginPath() {},
      fill() {},
      clearRect() {},
      roundRect() {},
      fillText() {},
      measureText: () => ({ width: 20 }),
      createLinearGradient: () => ({ addColorStop() {} }),
      fillRect(x: number, y: number, w: number, h: number) {
        rects.push([x, y, w, h]);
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
    setDevicePixelRatio(1.25);
    const { container } = render(
      <SpectrogramLabels
        waveHeight={HEIGHT}
        numChannels={1}
        frequencyScaleFn={(f, min, max) => (f - min) / (max - min)}
        minFrequency={0}
        maxFrequency={20000}
      />
    );
    const [[width, height]] = sizeAttributes(container);
    expect(Number.isInteger(Number(width))).toBe(true);
    expect(height).toBe('126');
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

    const scale = (ticks: Map<number, number>) => (
      <WaveformViewInfoContext value={{ ...viewInfo, timeScaleHeight: 15 }}>
        <StyledTimeScale
          tickData={{ widthX: LENGTH, canvasInfo: ticks, timeMarkersWithPositions: [] }}
        />
      </WaveformViewInfoContext>
    );

    it('rounds width and height', () => {
      setDevicePixelRatio(1.5);
      const { container } = render(scale(new Map([[0, 15]])));
      // 15 × 1.5 = 22.5 → 23
      expect(sizeAttributes(container)).toEqual([
        ['1500', '23'],
        ['2', '23'],
      ]);
    });

    it('a chunk draws the ticks of its CSS width, not of a rounded-up canvas', () => {
      // The last chunk is 1 CSS px wide (1000..1001); rounded up it is 2 device
      // px at 1.5, which divided by 1.5 would reach past pixel 1001.
      setDevicePixelRatio(1.5);
      render(
        scale(
          new Map([
            [1000, 15],
            [1001, 15],
          ])
        )
      );
      expect(fillRects.get(1)?.map(([x]) => x)).toEqual([0]);
    });
  });
});
