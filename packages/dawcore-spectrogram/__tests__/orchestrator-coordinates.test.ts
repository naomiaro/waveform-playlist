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
 * `originX + chunkIndex * 1000`, and where a canvas is in the view uses scroll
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

  it('a clip under a changing tempo is drawn from the samples its segments say', async () => {
    // 4 s from sample 4000 on: 1 s over 500 px, then 3 s over 1200.
    const segments = [
      { start: 0, end: 1, pixelStart: 0, pixelEnd: 500 },
      { start: 1, end: 4, pixelStart: 500, pixelEnd: 1700 },
    ];
    orch.registerClip({
      clipId: 'c1',
      trackId: 't1',
      channelData: [new Float32Array(1)],
      sampleRate: 1000,
      durationSamples: 4000,
      offsetSamples: 4000,
    });
    [1000, 700].forEach((widthPx, chunkIndex) => {
      orch.registerCanvas({
        canvasId: 'c1-ch0-chunk' + chunkIndex,
        canvas: { width: widthPx, height: 100 } as unknown as OffscreenCanvas,
        clipId: 'c1',
        trackId: 't1',
        channelIndex: 0,
        chunkIndex,
        globalPixelOffset: 5000 + chunkIndex * 1000,
        widthPx,
        heightPx: 100,
        segments,
      });
    });
    const range = { visibleEndPx: 7000, bufferStartPx: 5000, bufferEndPx: 7000 };
    orch.setViewport({ visibleStartPx: 5000, ...range, samplesPerPixel: 10, sampleRate: 48000 });
    await new Promise((r) => setTimeout(r, 10));

    expect(mockPool.computeFFT.mock.calls[0][0].sampleRange).toEqual({ start: 4000, end: 8000 });
    const { columnSamples } = mockPool.renderChunks.mock.calls[0][0];
    expect(columnSamples.map((samples: Float64Array) => samples.length)).toEqual([1000, 700]);
    const [first, second] = columnSamples;
    expect([0, 250, 500, 900].map((x) => first[x])).toEqual([4000, 4500, 5000, 6000]);
    expect([0, 300, 699].map((x) => second[x])).toEqual([6250, 7000, 7997.5]);
  });

  it('a clip with no segments sends no samples', async () => {
    orch.registerClip({
      clipId: 'c1',
      trackId: 't1',
      channelData: [new Float32Array(1)],
      sampleRate: 1000,
      durationSamples: 4000,
      offsetSamples: 0,
    });
    orch.registerCanvas({
      canvasId: 'c1-ch0-chunk0',
      canvas: { width: 400, height: 100 } as unknown as OffscreenCanvas,
      clipId: 'c1',
      trackId: 't1',
      channelIndex: 0,
      chunkIndex: 0,
      globalPixelOffset: 0,
      widthPx: 400,
      heightPx: 100,
    });
    const range = { visibleEndPx: 1000, bufferStartPx: 0, bufferEndPx: 1000 };
    orch.setViewport({ visibleStartPx: 0, ...range, samplesPerPixel: 10 });
    await new Promise((r) => setTimeout(r, 10));
    expect(mockPool.renderChunks.mock.calls[0][0].columnSamples).toBeUndefined();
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
      // Without one in the config: as high as this audio goes.
      maxFrequency: 22050,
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
