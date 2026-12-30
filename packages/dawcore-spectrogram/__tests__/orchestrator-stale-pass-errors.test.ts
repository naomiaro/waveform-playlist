import { describe, it, expect, vi, afterEach } from 'vitest';
import type { SpectrogramConfig } from '@waveform-playlist/core';
import { makeOrchestratorWithMockPool } from './helpers/orchestratorTestUtils';

/**
 * An error from a pass that is no longer current ends that pass, by
 * `clipErrorAction` (#1003): a newer pass replaced it, or the orchestrator was
 * disposed. Nothing more is computed or drawn for it and nothing is reported.
 * A cache miss of a current pass is retried once (#558), so a retry is what a
 * pass that wrongly counts itself current would do.
 */
const config: SpectrogramConfig = { fftSize: 2048, frequencyScale: 'mel' };
const viewport = {
  visibleStartPx: 0,
  visibleEndPx: 500,
  bufferStartPx: 0,
  bufferEndPx: 1000,
  samplesPerPixel: 1024,
};

function setup() {
  const { orch, mockPool } = makeOrchestratorWithMockPool(config);
  let failFirst!: (err: Error) => void;
  mockPool.computeFFT.mockImplementationOnce(
    () => new Promise((_, reject) => (failFirst = reject))
  );
  orch.registerClip({
    clipId: 'c1',
    trackId: 't1',
    channelData: [new Float32Array(48000)],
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
  });
  const errors: unknown[] = [];
  orch.addEventListener('viewport-error', (e) => errors.push(e));
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  return { orch, mockPool, errors, warn, fail: (err: Error) => failFirst(err) };
}

const flush = () => new Promise((r) => setTimeout(r, 10));
const callsAt = (calls: unknown[][], generation: number) =>
  calls.filter((call) => call[1] === generation).length;

afterEach(() => vi.restoreAllMocks());

describe('orchestrator — an error from a pass that is no longer current', () => {
  it('a newer pass: the replaced pass ends, and the newer one draws', async () => {
    const { orch, mockPool, errors, warn, fail } = setup();
    orch.setViewport(viewport);
    await flush();
    const first = mockPool.computeFFT.mock.calls[0][1] as number;

    orch.setConfig({ ...config, fftSize: 1024 }); // a newer pass
    fail(new Error('cache-miss for the replaced pass'));
    await flush();

    expect(callsAt(mockPool.computeFFT.mock.calls, first)).toBe(1); // no retry
    expect(callsAt(mockPool.renderChunks.mock.calls, first)).toBe(0);
    expect(callsAt(mockPool.renderChunks.mock.calls, first + 1)).toBe(1);
    expect(errors).toEqual([]);
    expect(warn).not.toHaveBeenCalled();
    orch.dispose();
  });

  it('a disposed orchestrator: the pass ends', async () => {
    const { orch, mockPool, errors, warn, fail } = setup();
    orch.setViewport(viewport);
    await flush();

    orch.dispose();
    fail(new Error('cache-miss after dispose'));
    await flush();

    expect(mockPool.computeFFT).toHaveBeenCalledTimes(1); // no retry
    expect(mockPool.renderChunks).not.toHaveBeenCalled();
    expect(errors).toEqual([]);
    expect(warn).not.toHaveBeenCalled();
  });
});
