import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, cleanup } from '@testing-library/react';
import { Channel } from '../components/Channel';
import { WaveformViewInfoContext, useWaveformViewInfo } from '../contexts/WaveformViewInfo';
import { DEFAULT_WAVE_HEIGHT } from '@waveform-playlist/core';

// #689: the distance from one bar to the next is at least one pixel. With a
// step of 0 the first bar position was NaN and nothing was drawn; with a
// negative step the loop over the bars would not end. #819: a fractional step
// is rounded up to whole peaks (core's barStep), so each bar reads whole peaks.

function createMockCtx() {
  return {
    resetTransform: vi.fn(),
    clearRect: vi.fn(),
    scale: vi.fn(),
    fillRect: vi.fn(),
    beginPath: vi.fn(),
    rect: vi.fn(),
    roundRect: vi.fn(),
    fill: vi.fn(),
    createLinearGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
    imageSmoothingEnabled: false,
    fillStyle: '',
  };
}

const PEAKS = new Int8Array([-32, 32, -32, 32, -32, 32, -32, 32]);
const baseProps = {
  index: 0,
  data: PEAKS,
  bits: 8 as const,
  length: 4,
  waveHeight: 80,
  drawMode: 'normal' as const,
};

describe('Channel with bars that give no step', () => {
  let mockCtx: ReturnType<typeof createMockCtx>;

  beforeEach(() => {
    mockCtx = createMockCtx();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
      mockCtx as unknown as CanvasRenderingContext2D
    );
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('draws one bar per pixel for a bar and gap that come to 0', () => {
    render(<Channel {...baseProps} barWidth={1} barGap={-1} />);
    expect(mockCtx.fillRect.mock.calls.map((call) => call[0])).toEqual([0, 1, 2, 3]);
  });

  it('ends for a negative step', () => {
    render(<Channel {...baseProps} barWidth={2} barGap={-5} />);
    expect(mockCtx.fillRect.mock.calls.map((call) => call[0])).toEqual([0, 1, 2, 3]);
  });

  it('steps by whole peaks for a fractional bar, and draws each bar from its peaks', () => {
    // Peaks of growing size: a bar that read a max as a min, or no peak at
    // all, would come out with another height.
    const data = new Int8Array([-16, 16, -32, 32, -48, 48, -64, 64]);
    render(<Channel {...baseProps} data={data} barWidth={1.5} barGap={0} />);
    const bars = mockCtx.fillRect.mock.calls.map(([x, , width, height]) => ({
      x,
      width,
      height,
    }));
    // Step 2 (1.5 rounded up): bar 0 spans peaks 0-1 (32/128 of 40), bar 2 peaks 2-3 (64/128).
    expect(bars).toEqual([
      { x: 0, width: 1.5, height: 20 },
      { x: 2, width: 1.5, height: 40 },
    ]);
  });
});

describe('WaveformViewInfoContext', () => {
  it('has exactly the fields a view draws with, and their defaults', () => {
    let info: ReturnType<typeof useWaveformViewInfo> | undefined;
    const Reader = () => {
      info = useWaveformViewInfo();
      return null;
    };
    render(<Reader />);
    expect(info).toEqual({
      axis: expect.objectContaining({ samplesPerPixel: 1024, sampleRate: 48000 }),
      waveHeight: DEFAULT_WAVE_HEIGHT,
      timeScaleHeight: 30,
      barWidth: 1,
      barGap: 0,
      roundedBars: false,
      progressBarWidth: 1,
    });
    expect(WaveformViewInfoContext).toBeDefined();
  });
});
