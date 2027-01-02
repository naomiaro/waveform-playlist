// A clip registered again with the audio it has, or sharing another clip's: the
// audio does not go to the workers again, and only what is new is drawn.
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CanvasRegistration } from '../src/orchestrator/registrations';
import { makeOrchestratorWithMockPool } from './helpers/orchestratorTestUtils';

const channel = new Float32Array(48000);
const settle = () => new Promise((resolve) => setTimeout(resolve, 5));

const audio = {};
const clip = {
  clipId: 'c',
  trackId: 't',
  audio,
  channelData: [channel],
  sampleRate: 48000,
  offsetSamples: 10000,
  durationSamples: 20000,
};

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

const view = {
  visibleStartPx: 0,
  visibleEndPx: 500,
  bufferStartPx: 0,
  bufferEndPx: 500,
  samplesPerPixel: 100,
};

async function drawn() {
  const { orch, mockPool } = makeOrchestratorWithMockPool({ fftSize: 256 });
  orch.registerClip(clip);
  orch.registerCanvas(canvas('one'));
  orch.setViewport(view);
  await settle();
  const [[{ clipId: audioKey }]] = mockPool.computeFFT.mock.calls;
  mockPool.computeFFT.mockClear();
  mockPool.registerAudioData.mockClear();
  const setPart = (part: { offsetSamples: number; durationSamples: number }) =>
    orch.registerClip({ ...clip, ...part });
  return { orch, mockPool, setPart, audioKey };
}

const computedParts = (mockPool: Awaited<ReturnType<typeof drawn>>['mockPool']) =>
  mockPool.computeFFT.mock.calls.map(([{ offsetSamples, durationSamples }]) => ({
    offsetSamples,
    durationSamples,
  }));

describe('SpectrogramOrchestrator: a clip registered again', () => {
  afterEach(() => vi.restoreAllMocks());

  it('sends no audio, and leaves the canvases there are with the part they had', async () => {
    const { orch, mockPool, setPart } = await drawn();
    setPart({ offsetSamples: 4000, durationSamples: 26000 });
    await settle();
    expect(mockPool.registerAudioData).not.toHaveBeenCalled();
    expect(mockPool.computeFFT).not.toHaveBeenCalled();
    orch.setColorMap('magma'); // draws every canvas again
    await settle();
    expect(computedParts(mockPool)).toEqual([{ offsetSamples: 10000, durationSamples: 20000 }]);
  });

  it.each([
    ['longer', { offsetSamples: 10000, durationSamples: 26000 }],
    ['from elsewhere', { offsetSamples: 4000, durationSamples: 20000 }],
  ])('a canvas that comes after the clip is %s has that part', async (_, part) => {
    const { orch, mockPool, setPart } = await drawn();
    setPart(part);
    orch.registerCanvas(canvas('two'));
    await settle();
    expect(computedParts(mockPool)).toEqual([part]);
  });

  it('a canvas keeps the part it was made for over a second change', async () => {
    const { orch, mockPool, setPart } = await drawn();
    setPart({ offsetSamples: 4000, durationSamples: 26000 });
    setPart({ offsetSamples: 6000, durationSamples: 24000 });
    orch.setColorMap('magma');
    await settle();
    expect(computedParts(mockPool)).toEqual([{ offsetSamples: 10000, durationSamples: 20000 }]);
  });

  it('draws neighbouring chunks of one channel each from its own part', async () => {
    const { orch, mockPool, setPart } = await drawn();
    const part = { offsetSamples: 4000, durationSamples: 26000 };
    setPart(part);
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
    const { orch, mockPool, setPart } = await drawn();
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
      setPart(part);
      const place = { chunkIndex, globalPixelOffset: chunkIndex * 1000, widthPx: 1000 };
      orch.registerCanvas({ ...canvas(id), ...place });
    });
    await settle();
    expect(computedParts(mockPool)).toEqual([part]);
    expect(mockPool.renderChunks.mock.lastCall![0].canvasIds).toEqual(ids);
  });

  it.each([
    ['under another name', {}],
    ['without one', undefined],
  ])('with other audio %s it is drawn whole from its new part', async (_, other) => {
    const { orch, mockPool, setPart, audioKey } = await drawn();
    const part = { offsetSamples: 500, durationSamples: 9000 };
    setPart({ offsetSamples: 4000, durationSamples: 26000 });
    orch.registerClip({ ...clip, audio: other, ...part });
    await settle();
    expect(computedParts(mockPool)).toEqual([part]);
    const [[now]] = mockPool.computeFFT.mock.calls;
    expect(mockPool.registerAudioData.mock.calls.map(([id]) => id)).toEqual([now.clipId]);
    expect(mockPool.unregisterAudioData).toHaveBeenCalledTimes(1);
    expect(audioKey).not.toBe(now.clipId);
    expect(mockPool.unregisterAudioData).toHaveBeenCalledWith(audioKey);
  });

  it('a clip registered without a name for its audio is drawn again each time', async () => {
    const { orch, mockPool } = await drawn();
    const { audio: _named, ...unnamed } = clip;
    orch.registerClip(unnamed);
    orch.registerClip(unnamed);
    await settle();
    expect(mockPool.registerAudioData).toHaveBeenCalledTimes(2);
    expect(mockPool.unregisterAudioData).toHaveBeenCalledTimes(2);
    expect(computedParts(mockPool)).toHaveLength(1);
  });

  it('a canvas with a part of its own is drawn from that, whatever the clip has', async () => {
    const { orch, mockPool, setPart } = await drawn();
    orch.unregisterCanvas('one');
    const part = { offsetSamples: 7, durationSamples: 9 };
    orch.registerCanvas({ ...canvas('two'), part });
    setPart({ offsetSamples: 4000, durationSamples: 26000 });
    await settle();
    orch.registerClip({ ...clip, audio: {} });
    await settle();
    expect(computedParts(mockPool)).toEqual([part, part]);
  });

  it('with nothing new it reads no audio, sends nothing and draws nothing', async () => {
    const { orch, mockPool } = await drawn();
    const channelData = vi.fn();
    orch.registerClip({
      ...clip,
      get channelData() {
        channelData();
        return [channel];
      },
    });
    await settle();
    expect(channelData).not.toHaveBeenCalled();
    expect(mockPool.registerAudioData).not.toHaveBeenCalled();
    expect(mockPool.computeFFT).not.toHaveBeenCalled();
    expect(mockPool.abortGeneration).toHaveBeenCalledTimes(1); // the first viewport's
  });

  it('clips that share audio send it once, and let it go with the last of them', async () => {
    const { orch, mockPool } = await drawn();
    orch.registerClip({ ...clip, clipId: 'd' });
    expect(orch.registeredClipIds()).toEqual(['c', 'd']);
    orch.unregisterClip('c');
    expect(mockPool.registerAudioData).not.toHaveBeenCalled();
    expect(mockPool.unregisterAudioData).not.toHaveBeenCalled();
    orch.registerClip({ ...clip, clipId: 'd', audio: {} });
    expect(mockPool.unregisterAudioData).toHaveBeenCalledTimes(1);
    expect(mockPool.registerAudioData).toHaveBeenCalledTimes(1);
    // The first audio is known no more: it is sent again.
    orch.registerClip({ ...clip, clipId: 'e' });
    expect(mockPool.registerAudioData).toHaveBeenCalledTimes(2);
    expect(orch.registeredClipIds()).toEqual(['d', 'e']);
  });

  it('a clip that comes back is drawn from the part it has then', async () => {
    const { orch, mockPool, setPart } = await drawn();
    setPart({ offsetSamples: 4000, durationSamples: 26000 });
    orch.unregisterClip('c');
    const part = { offsetSamples: 1, durationSamples: 2 };
    setPart(part);
    await settle();
    expect(computedParts(mockPool)).toEqual([part]);
  });

  it('a clip on another track is drawn with the look of that track', async () => {
    const { orch, mockPool } = makeOrchestratorWithMockPool({ fftSize: 256 });
    orch.setTrackSettings('u', { config: { fftSize: 512 } });
    let trackId = 't';
    orch.registerClip(clip);
    orch.registerCanvas({
      ...canvas('one'),
      get trackId() {
        return trackId;
      },
    });
    orch.setViewport(view);
    await settle();
    trackId = 'u';
    orch.registerClip({ ...clip, trackId });
    await settle();
    expect(mockPool.computeFFT.mock.calls.map(([{ config }]) => config.fftSize)).toEqual([
      256, 512,
    ]);
    expect(mockPool.registerAudioData).toHaveBeenCalledTimes(1);
  });

  it('is the part a canvas registered later is drawn from', async () => {
    const { orch, mockPool, setPart } = await drawn();
    orch.unregisterCanvas('one');
    const part = { offsetSamples: 0, durationSamples: 30000 };
    setPart(part);
    await settle();
    expect(mockPool.computeFFT).not.toHaveBeenCalled();
    orch.registerCanvas(canvas('two'));
    await settle();
    expect(computedParts(mockPool)).toEqual([part]);
  });

  it.each([
    ['an offset below 0', { offsetSamples: -1, durationSamples: 100 }],
    ['an offset that is not a number', { offsetSamples: NaN, durationSamples: 100 }],
    ['a length of 0', { offsetSamples: 0, durationSamples: 0 }],
  ])('%s is ignored, with a warning', async (_what, part) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { orch, mockPool } = await drawn();
    orch.registerClip({ ...clip, audio: {}, ...part });
    await settle();
    expect(mockPool.computeFFT).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toContain('registerClip: invalid part of clip c');
  });

  it('does nothing after dispose', async () => {
    const { orch, mockPool } = await drawn();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    orch.dispose();
    orch.registerClip({ ...clip, clipId: 'd' });
    orch.unregisterClip('c');
    expect(warn).not.toHaveBeenCalled();
    expect(orch.registeredClipIds()).toEqual([]);
    expect(mockPool.registerAudioData).not.toHaveBeenCalled();
  });
});
