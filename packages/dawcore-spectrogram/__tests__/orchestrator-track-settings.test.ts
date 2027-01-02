// Each track is drawn with its own config and colour map (`setTrackSettings`);
// what it leaves out comes from `setConfig` and `setColorMap`.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { ColorMapValue } from '@waveform-playlist/core';
import type { SpectrogramOrchestrator } from '../src/orchestrator/SpectrogramOrchestrator';
import { getColorMap } from '../src/computation';
import {
  clipOfAudio,
  makeOrchestratorWithMockPool,
  type MockPool,
} from './helpers/orchestratorTestUtils';

const viewport = {
  visibleStartPx: 0,
  visibleEndPx: 2000,
  bufferStartPx: 0,
  bufferEndPx: 2000,
  samplesPerPixel: 10,
};
const settle = () => new Promise((r) => setTimeout(r, 10));

describe('SpectrogramOrchestrator.setTrackSettings', () => {
  let orch: SpectrogramOrchestrator;
  let pool: MockPool;
  let ready: string[];
  let firstComputes: { a: Array<{ sampleRange: { end: number } }> };

  function addTrack(trackId: string): void {
    const clipId = `clip-${trackId}`;
    orch.registerClip({
      clipId,
      trackId,
      channelData: [new Float32Array(48000)],
      sampleRate: 48000,
      durationSamples: 48000,
      offsetSamples: 0,
    });
    orch.registerCanvas({
      canvasId: `${clipId}-ch0-chunk0`,
      canvas: {} as OffscreenCanvas,
      clipId,
      trackId,
      channelIndex: 0,
      chunkIndex: 0,
      globalPixelOffset: 0,
      widthPx: 1000,
      heightPx: 100,
    });
  }
  /** What each clip was last computed and drawn with, by clip id. */
  const lastOf = (clipId: string) => {
    const computed = computesOf(clipId);
    const drawn = pool.renderChunks.mock.calls
      .map(([p]) => p)
      .filter((p) => p.canvasIds[0].startsWith(clipId));
    return { config: computed[computed.length - 1]?.config, drawn: drawn[drawn.length - 1] };
  };
  const computesOf = (clipId: string) =>
    pool.computeFFT.mock.calls
      .map(([p]) => p)
      .filter((p) => clipOfAudio(orch, p.clipId) === clipId);
  const lut = (map: ColorMapValue) => new Uint8Array(getColorMap(map));

  beforeEach(async () => {
    ({ orch, mockPool: pool } = makeOrchestratorWithMockPool({ fftSize: 2048, gainDb: 5 }));
    ready = [];
    orch.addEventListener('viewport-ready', (e) =>
      ready.push((e as CustomEvent<{ trackId: string }>).detail.trackId)
    );
    addTrack('a');
    addTrack('b');
    orch.setViewport(viewport);
    await settle();
    firstComputes = { a: computesOf('clip-a') };
    pool.computeFFT.mockClear();
    pool.abortGeneration.mockClear();
    ready.length = 0;
  });
  afterEach(() => orch.dispose());

  it('draws that track alone, with its own fields and the shared ones', async () => {
    const [before] = firstComputes.a;
    const config = { fftSize: 256, minFrequency: 80, maxFrequency: 900, rangeDb: 30 } as const;
    orch.setTrackSettings('b', { config: { ...config, frequencyScale: 'linear' } });
    await settle();
    expect(computesOf('clip-a')).toEqual([]);
    expect(lastOf('clip-b').config).toEqual({ ...config, frequencyScale: 'linear', gainDb: 5 });
    expect(lastOf('clip-b').drawn).toMatchObject({
      frequencyScale: 'linear',
      minFrequency: 80,
      maxFrequency: 900,
      gainDb: 5,
      rangeDb: 30,
    });
    expect(ready).toEqual(['b']);
    // The samples asked for reach as far beyond the canvas as this FFT needs.
    const [now] = computesOf('clip-b');
    expect(before.sampleRange.end - now.sampleRange.end).toBe(2048 - 256);
  });

  it('has a colour map per track, and the shared one without', async () => {
    orch.setTrackSettings('b', { colorMap: 'magma' });
    await settle();
    expect(lastOf('clip-a').drawn.colorLUT).toEqual(lut('viridis'));
    expect(lastOf('clip-b').drawn.colorLUT).toEqual(lut('magma'));
    expect(computesOf('clip-a')).toEqual([]);
    expect(lastOf('clip-b').config).toEqual({ fftSize: 2048, gainDb: 5 });

    orch.setColorMap('grayscale');
    await settle();
    expect(lastOf('clip-a').drawn.colorLUT).toEqual(lut('grayscale'));
    expect(lastOf('clip-b').drawn.colorLUT).toEqual(lut('magma'));
  });

  it('takes the shared config as it is after a setConfig', async () => {
    orch.setTrackSettings('b', { config: { fftSize: 256 } });
    orch.setConfig({ fftSize: 4096, gainDb: 9 });
    await settle();
    expect(lastOf('clip-a').config).toEqual({ fftSize: 4096, gainDb: 9 });
    expect(lastOf('clip-b').config).toEqual({ fftSize: 256, gainDb: 9 });
  });

  it('replaces the settings the track had, and null takes them away', async () => {
    orch.setTrackSettings('b', { config: { fftSize: 256 }, colorMap: 'magma' });
    orch.setTrackSettings('b', { config: { gainDb: 1 } });
    await settle();
    expect(lastOf('clip-b').config).toEqual({ fftSize: 2048, gainDb: 1 });
    expect(lastOf('clip-b').drawn.colorLUT).toEqual(lut('viridis'));
    orch.setTrackSettings('b', null);
    await settle();
    expect(lastOf('clip-b').config).toEqual({ fftSize: 2048, gainDb: 5 });
  });

  it('draws nothing again for the settings the track has', async () => {
    const config = { fftSize: 256 } as const;
    orch.setTrackSettings('b', null);
    orch.setTrackSettings('b', {});
    await settle();
    expect(pool.computeFFT).not.toHaveBeenCalled();
    orch.setTrackSettings('b', { config, colorMap: 'magma' });
    await settle();
    orch.setTrackSettings('b', { config, colorMap: 'magma' });
    orch.setTrackSettings('b', { config: { ...config }, colorMap: 'magma' });
    await settle();
    expect(pool.computeFFT).toHaveBeenCalledTimes(1);
  });

  it('is kept for a track that has no canvas yet, and does not stop the others', async () => {
    orch.setTrackSettings('late', { config: { fftSize: 512 } });
    await settle();
    expect(pool.abortGeneration).not.toHaveBeenCalled();
    expect(pool.computeFFT).not.toHaveBeenCalled();
    addTrack('late');
    await settle();
    expect(lastOf('clip-late').config).toEqual({ fftSize: 512, gainDb: 5 });
  });
});
