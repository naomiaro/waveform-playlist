import { describe, it, expect, beforeEach, vi } from 'vitest';
import type { SpectrogramOrchestrator } from '../src/orchestrator/SpectrogramOrchestrator';
import type { SpectrogramConfig } from '@waveform-playlist/core';
import { makeOrchestratorWithMockPool, type MockPool } from './helpers/orchestratorTestUtils';

const defaultConfig: SpectrogramConfig = {
  fftSize: 2048,
  frequencyScale: 'mel',
};

/**
 * Canvas `globalPixelOffset` is TIMELINE-absolute (<daw-spectrogram> registers
 * `originX + chunkIndex * 1000`, and viewport classification uses scroll
 * pixels). File-space sample math must therefore use CLIP-RELATIVE pixels —
 * `chunkIndex * MAX_CANVAS_WIDTH` — or a clip placed at timeline position T
 * computes its FFT over audio shifted late by T samples (#554).
 */
describe('SpectrogramOrchestrator — clip-relative sample ranges (#554)', () => {
  let orch: SpectrogramOrchestrator;
  let mockPool: MockPool;

  beforeEach(() => {
    ({ orch, mockPool } = makeOrchestratorWithMockPool(defaultConfig));
  });

  it('a trimmed clip positioned mid-timeline gets an FFT range derived from clip-relative pixels', async () => {
    // Clip: audio-file offset 4000, 40000 samples long, placed at timeline
    // pixel 5000 (originX = 5000). Two 1000px chunks at 10 samples/pixel.
    orch.registerClip({
      clipId: 'c1',
      trackId: 't1',
      channelData: [new Float32Array(48000)],
      sampleRate: 48000,
      durationSamples: 40000,
      offsetSamples: 4000,
    });
    for (let i = 0; i < 2; i++) {
      orch.registerCanvas({
        canvasId: 'c1-ch0-chunk' + i,
        canvas: { width: 1000, height: 100 } as unknown as OffscreenCanvas,
        clipId: 'c1',
        trackId: 't1',
        channelIndex: 0,
        chunkIndex: i,
        globalPixelOffset: 5000 + i * 1000, // timeline-absolute
        widthPx: 1000,
        heightPx: 100,
      });
    }

    orch.setViewport({
      visibleStartPx: 5000,
      visibleEndPx: 7000,
      bufferStartPx: 5000,
      bufferEndPx: 7000,
      samplesPerPixel: 10,
    });
    await new Promise((r) => setTimeout(r, 10));

    expect(mockPool.computeFFT).toHaveBeenCalled();
    const fftParams = mockPool.computeFFT.mock.calls[0][0];
    // Clip-relative pixels 0..2000 at 10 spp → file samples 4000..24000,
    // padded by fftSize (2048) and clamped to the clip: [4000, 26048].
    expect(fftParams.sampleRange).toEqual({ start: 4000, end: 26048 });

    expect(mockPool.renderChunks).toHaveBeenCalled();
    const renderParams = mockPool.renderChunks.mock.calls[0][0];
    // renderChunks pixel offsets are clip-relative (chunkIndex * 1000),
    // matching the worker's fileSample = offsetSamples + pixel · spp mapping.
    expect(renderParams.globalPixelOffsets).toEqual([0, 1000]);
  });

  it("a clip at another rate than the viewport's gets both rates converted or sent on (#1263)", async () => {
    orch.registerClip({
      clipId: 'c1',
      trackId: 't1',
      channelData: [new Float32Array(1)],
      sampleRate: 44100,
      durationSamples: 10_000_000,
      offsetSamples: 0,
    });
    orch.registerCanvas({
      canvasId: 'c1-ch0-chunk1',
      canvas: { width: 1000, height: 100 } as unknown as OffscreenCanvas,
      clipId: 'c1',
      trackId: 't1',
      channelIndex: 0,
      chunkIndex: 1,
      globalPixelOffset: 1000,
      widthPx: 1000,
      heightPx: 100,
    });
    const viewport = {
      visibleStartPx: 1000,
      visibleEndPx: 2000,
      bufferStartPx: 1000,
      bufferEndPx: 2000,
      samplesPerPixel: 480,
      sampleRate: 48000,
    };
    orch.setViewport(viewport);
    await new Promise((r) => setTimeout(r, 10));

    // 480 samples at 48 kHz are 441 at 44.1 kHz: 441000..882000, padded by 2048.
    expect(mockPool.computeFFT.mock.calls[0][0].sampleRange).toEqual({
      start: 438952,
      end: 884048,
    });
    expect(mockPool.renderChunks.mock.calls[0][0]).toMatchObject({
      samplesPerPixel: 480,
      contextSampleRate: 48000,
    });

    // The same viewport at another rate is another mapping: drawn again.
    mockPool.computeFFT.mockClear();
    orch.setViewport({ ...viewport });
    await new Promise((r) => setTimeout(r, 10));
    expect(mockPool.computeFFT).not.toHaveBeenCalled();
    orch.setViewport({ ...viewport, sampleRate: 44100 });
    await new Promise((r) => setTimeout(r, 10));
    expect(mockPool.computeFFT.mock.calls[0][0].sampleRange).toEqual({
      start: 477952,
      end: 962048,
    });

    // A rate that is not a positive number is refused.
    mockPool.computeFFT.mockClear();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    orch.setViewport({ ...viewport, sampleRate: 0 });
    await new Promise((r) => setTimeout(r, 10));
    expect(mockPool.computeFFT).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('invalid state'));
    warn.mockRestore();
  });
});
