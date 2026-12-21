// #1281: a canvas registered with `mono` (its caller draws the clip with one
// channel) draws the mono mix: the orchestrator asks the worker for the
// mixed-down FFT instead of channel 0's alone. Without `mono` it asks for the
// canvas's channel.
import { describe, it, expect, beforeEach } from 'vitest';
import type { SpectrogramOrchestrator } from '../src/orchestrator/SpectrogramOrchestrator';
import type { SpectrogramConfig } from '@waveform-playlist/core';
import { makeOrchestratorWithMockPool, type MockPool } from './helpers/orchestratorTestUtils';

const config: SpectrogramConfig = { fftSize: 2048, frequencyScale: 'mel' };

const viewport = {
  visibleStartPx: 0,
  visibleEndPx: 2000,
  bufferStartPx: 0,
  bufferEndPx: 2000,
  samplesPerPixel: 10,
};

function registerClipAndCanvas(orch: SpectrogramOrchestrator, mono?: boolean): void {
  orch.registerClip({
    clipId: 'c1',
    trackId: 't1',
    channelData: [new Float32Array(48000), new Float32Array(48000)],
    sampleRate: 48000,
    durationSamples: 48000,
    offsetSamples: 0,
  });
  orch.registerCanvas({
    canvasId: 'c1-ch0-chunk0',
    canvas: { width: 1000, height: 100 } as unknown as OffscreenCanvas,
    clipId: 'c1',
    trackId: 't1',
    channelIndex: 0,
    chunkIndex: 0,
    globalPixelOffset: 0,
    widthPx: 1000,
    heightPx: 100,
    ...(mono === undefined ? {} : { mono }),
  });
}

async function settle(): Promise<void> {
  await new Promise((r) => setTimeout(r, 10));
}

describe('SpectrogramOrchestrator — mono mix (#1281)', () => {
  let orch: SpectrogramOrchestrator;
  let mockPool: MockPool;

  beforeEach(() => {
    ({ orch, mockPool } = makeOrchestratorWithMockPool(config));
  });

  it('asks for the mono mix when the clip is drawn with one channel', async () => {
    registerClipAndCanvas(orch, true);
    orch.setViewport(viewport);
    await settle();
    expect(mockPool.computeFFT).toHaveBeenCalled();
    expect(mockPool.computeFFT.mock.calls[0][0]).toMatchObject({ mono: true });
  });

  it('asks for the canvas channel when the clip is drawn with its channels', async () => {
    registerClipAndCanvas(orch, false);
    orch.setViewport(viewport);
    await settle();
    expect(mockPool.computeFFT).toHaveBeenCalled();
    expect(mockPool.computeFFT.mock.calls[0][0]).toMatchObject({ mono: false });
  });

  it('defaults to the canvas channel when the registration says nothing', async () => {
    registerClipAndCanvas(orch);
    orch.setViewport(viewport);
    await settle();
    expect(mockPool.computeFFT).toHaveBeenCalled();
    expect(mockPool.computeFFT.mock.calls[0][0]).toMatchObject({ mono: false });
  });
});
