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

  it('draws the new part and sends no audio', async () => {
    const { orch, mockPool } = await drawn();
    const part = { offsetSamples: 4000, durationSamples: 26000 };
    orch.setClipPart('c', part);
    await settle();
    expect(computedParts(mockPool)).toEqual([part]);
    expect(mockPool.computeFFT.mock.calls[0][0].channelDataArrays).toEqual([channel]);
    expect(mockPool.registerAudioData).not.toHaveBeenCalled();
  });

  it('draws nothing for the part the clip has', async () => {
    const { orch, mockPool } = await drawn();
    orch.setClipPart('c', { offsetSamples: 10000, durationSamples: 20000 });
    await settle();
    expect(mockPool.computeFFT).not.toHaveBeenCalled();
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
