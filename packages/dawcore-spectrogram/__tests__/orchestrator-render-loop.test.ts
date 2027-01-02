import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { SpectrogramOrchestrator } from '../src/orchestrator/SpectrogramOrchestrator';
import type { SpectrogramConfig } from '@waveform-playlist/core';
import {
  ONE_BY_ONE,
  makeOrchestratorWithMockPool,
  type MockPool,
} from './helpers/orchestratorTestUtils';
import { SpectrogramAbortError } from '../src/worker';

const defaultConfig: SpectrogramConfig = { fftSize: 2048, frequencyScale: 'mel' };

const viewport = {
  visibleStartPx: 0,
  visibleEndPx: 2000,
  bufferStartPx: 0,
  bufferEndPx: 2000,
  samplesPerPixel: 10,
};

function registerClipAndCanvas(orch: SpectrogramOrchestrator, chunkIndex = 0): void {
  if (chunkIndex === 0) {
    orch.registerClip({
      clipId: 'c1',
      trackId: 't1',
      channelData: [new Float32Array(48000)],
      sampleRate: 48000,
      durationSamples: 48000,
      offsetSamples: 0,
    });
  }
  orch.registerCanvas({
    canvasId: 'c1-ch0-chunk' + chunkIndex,
    canvas: { width: 1000, height: 100 } as unknown as OffscreenCanvas,
    clipId: 'c1',
    trackId: 't1',
    channelIndex: 0,
    chunkIndex,
    globalPixelOffset: chunkIndex * 1000,
    widthPx: 1000,
    heightPx: 100,
  });
}

describe('SpectrogramOrchestrator — render loop (#558)', () => {
  let orch: SpectrogramOrchestrator;
  let mockPool: MockPool;

  beforeEach(() => {
    ({ orch, mockPool } = makeOrchestratorWithMockPool(defaultConfig));
  });

  it('coalesces schedule requests that arrive while a render is in flight', async () => {
    let releaseCompute: (v: { cacheKey: string }) => void = () => {};
    mockPool.computeFFT.mockImplementation(
      () => new Promise<{ cacheKey: string }>((resolve) => (releaseCompute = resolve))
    );

    registerClipAndCanvas(orch, 0);
    orch.setViewport(viewport);
    await new Promise((r) => setTimeout(r, 5));
    expect(mockPool.computeFFT).toHaveBeenCalledTimes(1);

    // A canvas registration mid-render must NOT start a concurrent runRender
    // for the same generation.
    registerClipAndCanvas(orch, 1);
    await new Promise((r) => setTimeout(r, 5));
    expect(mockPool.computeFFT).toHaveBeenCalledTimes(1);

    // ...but the queued request must run after the in-flight render settles,
    // picking up the new canvas.
    mockPool.computeFFT.mockImplementation(() => Promise.resolve({ cacheKey: 'k' }));
    releaseCompute({ cacheKey: 'k' });
    await new Promise((r) => setTimeout(r, 10));
    expect(mockPool.computeFFT.mock.calls.length).toBeGreaterThanOrEqual(2);
  });

  it('retries a render group once when the FFT cache entry was evicted between compute and render', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const errors: unknown[] = [];
    orch.addEventListener('viewport-error', (e) => errors.push((e as CustomEvent).detail));

    mockPool.renderChunks
      .mockImplementationOnce(() =>
        Promise.reject(new Error('cache-miss: key "k" not found (cache has 0 entries)'))
      )
      .mockImplementation(() => Promise.resolve());

    registerClipAndCanvas(orch, 0);
    orch.setViewport(viewport);
    await new Promise((r) => setTimeout(r, 15));

    // Recomputed + re-rendered instead of surfacing a viewport-error.
    expect(mockPool.computeFFT).toHaveBeenCalledTimes(2);
    expect(mockPool.renderChunks).toHaveBeenCalledTimes(2);
    expect(errors).toEqual([]);
    warnSpy.mockRestore();
  });

  it('goes on with the track when the retry finds its computation dropped', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const errors: unknown[] = [];
    orch.addEventListener('viewport-error', (e) => errors.push((e as CustomEvent).detail));
    const ready = vi.fn();
    orch.addEventListener('viewport-ready', ready);

    mockPool.computeFFT
      .mockImplementationOnce(() => Promise.resolve({ cacheKey: 'k' }))
      // The retry: the clip's audio is removed while this computation runs.
      .mockImplementationOnce(() => {
        orch.unregisterClip('c1');
        return Promise.reject(new SpectrogramAbortError());
      })
      .mockImplementation(() => Promise.resolve({ cacheKey: 'k' }));
    mockPool.renderChunks.mockImplementationOnce(() =>
      Promise.reject(new Error('cache-miss: key "k" not found (cache has 0 entries)'))
    );

    orch.setConfig(ONE_BY_ONE);
    registerClipAndCanvas(orch, 0);
    orch.registerClip({
      clipId: 'c2',
      trackId: 't1',
      channelData: [new Float32Array(48000)],
      sampleRate: 48000,
      durationSamples: 48000,
      offsetSamples: 0,
    });
    orch.registerCanvas({
      canvasId: 'c2-ch0-chunk0',
      canvas: { width: 1000, height: 100 } as unknown as OffscreenCanvas,
      clipId: 'c2',
      trackId: 't1',
      channelIndex: 0,
      chunkIndex: 0,
      globalPixelOffset: 1000,
      widthPx: 1000,
      heightPx: 100,
    });
    orch.setViewport(viewport);
    await new Promise((r) => setTimeout(r, 15));

    // c1's first computation, c1's retry, then c2's.
    expect(mockPool.computeFFT).toHaveBeenCalledTimes(3);
    expect(mockPool.renderChunks).toHaveBeenCalledTimes(2);
    expect(errors).toEqual([]);
    // Nothing will draw the dropped group, so the track is ready in this pass.
    expect(ready).toHaveBeenCalledTimes(1);
    warnSpy.mockRestore();
  });

  it.each([
    ['removed', 'first'],
    ['replaced', 'first'],
    ['removed', 'second'],
    ['replaced', 'second'],
  ])(
    'does not compute again for a clip that was %s before its %s draw missed the cache',
    async (change, draw) => {
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const errors: unknown[] = [];
      orch.addEventListener('viewport-error', (e) => errors.push((e as CustomEvent).detail));
      const computesAtReady: number[] = [];
      orch.addEventListener('viewport-ready', () =>
        computesAtReady.push(mockPool.computeFFT.mock.calls.length)
      );
      const clip = {
        clipId: 'c1',
        trackId: 't1',
        channelData: [new Float32Array(48000)],
        sampleRate: 48000,
        durationSamples: 48000,
        offsetSamples: 0,
      };

      registerClipAndCanvas(orch, 0);
      orch.registerClip(clip);
      // The worker drops what it cached for a clip whose audio changes, so the
      // draw that was on its way misses.
      const miss = () =>
        Promise.reject(new Error('cache-miss: key "k" not found (cache has 0 entries)'));
      if (draw === 'second') mockPool.renderChunks.mockImplementationOnce(miss);
      mockPool.renderChunks.mockImplementationOnce(() => {
        if (change === 'removed') orch.unregisterClip('c1');
        else
          orch.registerClip({
            ...clip,
            channelData: [new Float32Array(24000)],
            durationSamples: 24000,
          });
        return miss();
      });
      orch.setViewport(viewport);
      await new Promise((r) => setTimeout(r, 15));

      // Per draw once from the old audio; a replaced clip then once from the new, in the queued pass.
      const computedFrom = mockPool.computeFFT.mock.calls.map(([params]) => params.clipId);
      const keyOf = (samples: number) =>
        mockPool.registerAudioData.mock.calls
          .filter(([, [channel]]) => channel.length === samples)
          .pop()?.[0];
      const expected = [
        ...(draw === 'second' ? [keyOf(48000), keyOf(48000)] : [keyOf(48000)]),
        ...(change === 'replaced' ? [keyOf(24000)] : []),
      ];
      expect(computedFrom).toEqual(expected);
      // Ready once, for a replaced clip only when it is drawn from its new audio.
      expect(computesAtReady).toEqual([expected.length]);
      expect(errors).toEqual([]);
      warnSpy.mockRestore();
    }
  );

  it('reports a second cache miss of the same group', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const errors: Error[] = [];
    orch.addEventListener('viewport-error', (e) => errors.push((e as CustomEvent).detail.error));
    const miss = () => Promise.reject(new Error('cache-miss: key "k" not found'));
    mockPool.renderChunks.mockImplementationOnce(miss).mockImplementationOnce(miss);

    registerClipAndCanvas(orch, 0);
    orch.setViewport(viewport);
    await new Promise((r) => setTimeout(r, 15));

    expect(mockPool.renderChunks).toHaveBeenCalledTimes(2);
    expect(errors.map((error) => error.message)).toEqual(['cache-miss: key "k" not found']);
    warnSpy.mockRestore();
  });

  it('is ready after the new drawing when a clip is replaced during the retry', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const computesAtReady: number[] = [];
    orch.addEventListener('viewport-ready', () =>
      computesAtReady.push(mockPool.computeFFT.mock.calls.length)
    );
    mockPool.computeFFT
      .mockImplementationOnce(() => Promise.resolve({ cacheKey: 'k' }))
      .mockImplementationOnce(() => {
        orch.registerClip({
          clipId: 'c1',
          trackId: 't1',
          channelData: [new Float32Array(24000)],
          sampleRate: 48000,
          durationSamples: 24000,
          offsetSamples: 0,
        });
        return Promise.reject(new SpectrogramAbortError());
      });
    mockPool.renderChunks.mockImplementationOnce(() =>
      Promise.reject(new Error('cache-miss: key "k" not found'))
    );

    registerClipAndCanvas(orch, 0);
    orch.setViewport(viewport);
    await new Promise((r) => setTimeout(r, 15));

    expect(computesAtReady).toEqual([3]);
    warnSpy.mockRestore();
  });

  it('does not retry an error that is not a cache miss', async () => {
    const errors: Error[] = [];
    orch.addEventListener('viewport-error', (e) => errors.push((e as CustomEvent).detail.error));
    mockPool.computeFFT.mockImplementationOnce(() => Promise.reject(new Error('boom')));

    registerClipAndCanvas(orch, 0);
    orch.setViewport(viewport);
    await new Promise((r) => setTimeout(r, 15));

    expect(mockPool.computeFFT).toHaveBeenCalledTimes(1);
    expect(errors.map((error) => error.message)).toEqual(['boom']);
  });
});
