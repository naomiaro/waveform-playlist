// `setClipPart`: another part of a clip's audio is drawn, without the audio
// going to the workers again.
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CanvasRegistration } from '../src/orchestrator/SpectrogramOrchestrator';
import { makeOrchestratorWithMockPool } from './helpers/orchestratorTestUtils';

const channel = new Float32Array(48000);
const settle = () => new Promise((resolve) => setTimeout(resolve, 5));

const canvas = (canvasId: string): CanvasRegistration => ({
  canvasId,
  canvas: {} as OffscreenCanvas,
  clipId: 'c',
  trackId: 't',
  channelIndex: 0,
  chunkIndex: 0,
  globalPixelOffset: 0,
  widthPx: 100,
  heightPx: 50,
});

async function drawn() {
  const { orch, mockPool } = makeOrchestratorWithMockPool({ fftSize: 256 });
  orch.registerClip({
    clipId: 'c',
    trackId: 't',
    channelData: [channel],
    sampleRate: 48000,
    offsetSamples: 10000,
    durationSamples: 20000,
  });
  orch.registerCanvas(canvas('one'));
  orch.setViewport({
    visibleStartPx: 0,
    visibleEndPx: 500,
    bufferStartPx: 0,
    bufferEndPx: 500,
    samplesPerPixel: 100,
  });
  await settle();
  mockPool.computeFFT.mockClear();
  mockPool.registerAudioData.mockClear();
  return { orch, mockPool };
}

const computedParts = (mockPool: Awaited<ReturnType<typeof drawn>>['mockPool']) =>
  mockPool.computeFFT.mock.calls.map(([{ offsetSamples, durationSamples }]) => ({
    offsetSamples,
    durationSamples,
  }));

describe('SpectrogramOrchestrator.setClipPart', () => {
  afterEach(() => vi.restoreAllMocks());

  it('sends no audio, and leaves the canvases there are with the part they had', async () => {
    const { orch, mockPool } = await drawn();
    orch.setClipPart('c', { offsetSamples: 4000, durationSamples: 26000 });
    await settle();
    expect(mockPool.registerAudioData).not.toHaveBeenCalled();
    expect(mockPool.computeFFT).not.toHaveBeenCalled();
    orch.setColorMap('magma'); // draws every canvas again
    await settle();
    expect(computedParts(mockPool)).toEqual([{ offsetSamples: 10000, durationSamples: 20000 }]);
  });

  it('a canvas keeps the part it was made for over a second change', async () => {
    const { orch, mockPool } = await drawn();
    orch.setClipPart('c', { offsetSamples: 4000, durationSamples: 26000 });
    orch.setClipPart('c', { offsetSamples: 6000, durationSamples: 24000 });
    orch.setColorMap('magma');
    await settle();
    expect(computedParts(mockPool)).toEqual([{ offsetSamples: 10000, durationSamples: 20000 }]);
  });

  it('draws neighbouring chunks of one channel each from its own part', async () => {
    const { orch, mockPool } = await drawn();
    const part = { offsetSamples: 4000, durationSamples: 26000 };
    orch.setClipPart('c', part);
    orch.registerCanvas({
      ...canvas('two'),
      chunkIndex: 1,
      globalPixelOffset: 1000,
    });
    orch.setViewport({
      visibleStartPx: 0,
      visibleEndPx: 1500,
      bufferStartPx: 0,
      bufferEndPx: 1500,
      samplesPerPixel: 10,
    });
    await settle();
    expect(computedParts(mockPool)).toEqual([
      { offsetSamples: 10000, durationSamples: 20000 },
      part,
    ]);
  });

  it('draws the chunks of one part together, also when it is told before each canvas', async () => {
    const { orch, mockPool } = await drawn();
    const part = { offsetSamples: 0, durationSamples: 30000 };
    orch.unregisterCanvas('one');
    orch.setViewport({
      visibleStartPx: 0,
      visibleEndPx: 3000,
      bufferStartPx: 0,
      bufferEndPx: 3000,
      samplesPerPixel: 10,
    });
    await settle();
    const ids = ['a', 'b', 'c'];
    ids.forEach((id, chunkIndex) => {
      orch.setClipPart('c', part);
      const place = { chunkIndex, globalPixelOffset: chunkIndex * 1000, widthPx: 1000 };
      orch.registerCanvas({ ...canvas(id), ...place });
    });
    await settle();
    expect(computedParts(mockPool)).toEqual([part]);
    expect(mockPool.renderChunks.mock.lastCall![0].canvasIds).toEqual(ids);
  });

  it('a clip registered again is drawn whole from its new part', async () => {
    const { orch, mockPool } = await drawn();
    const part = { offsetSamples: 500, durationSamples: 9000 };
    orch.setClipPart('c', { offsetSamples: 4000, durationSamples: 26000 });
    orch.registerClip({
      clipId: 'c',
      trackId: 't',
      channelData: [channel],
      sampleRate: 48000,
      ...part,
    });
    await settle();
    expect(computedParts(mockPool)).toEqual([part]);
  });

  it('is the part a canvas registered later is drawn from', async () => {
    const { orch, mockPool } = await drawn();
    orch.unregisterCanvas('one');
    const part = { offsetSamples: 0, durationSamples: 30000 };
    orch.setClipPart('c', part);
    await settle();
    expect(mockPool.computeFFT).not.toHaveBeenCalled();
    orch.registerCanvas(canvas('two'));
    await settle();
    expect(computedParts(mockPool)).toEqual([part]);
  });

  it.each([
    ['a clip it does not know', 'other', { offsetSamples: 0, durationSamples: 100 }],
    ['an offset below 0', 'c', { offsetSamples: -1, durationSamples: 100 }],
    ['an offset that is not a number', 'c', { offsetSamples: NaN, durationSamples: 100 }],
    ['a length of 0', 'c', { offsetSamples: 0, durationSamples: 0 }],
  ])('ignores %s, with a warning', async (_what, clipId, part) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { orch, mockPool } = await drawn();
    orch.setClipPart(clipId, part);
    await settle();
    expect(mockPool.computeFFT).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toContain('setClipPart');
  });

  it('does nothing after dispose', async () => {
    const { orch } = await drawn();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    orch.dispose();
    orch.setClipPart('c', { offsetSamples: 0, durationSamples: 100 });
    expect(warn).not.toHaveBeenCalled();
  });
});
