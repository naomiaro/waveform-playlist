// #1031: a clip moves and keeps its canvases. A registration whose
// `globalPixelOffset` is a getter says where the canvas is now, and the chunks
// on screen are drawn first.
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CanvasRegistration } from '../src/orchestrator/SpectrogramOrchestrator';
import { makeOrchestratorWithMockPool, settle } from './helpers/orchestratorTestUtils';

/** 1000 px of the timeline, and no buffer beside them. */
const showing = (from: number) => ({
  visibleStartPx: from,
  visibleEndPx: from + 1000,
  bufferStartPx: from,
  bufferEndPx: from + 1000,
  samplesPerPixel: 10,
});

/** A clip of six chunks, and the draws the worker was asked for. */
function setup() {
  const { orch, mockPool } = makeOrchestratorWithMockPool({ fftSize: 256 });
  const clip = { left: 0 };
  orch.registerClip({
    clipId: 'c',
    trackId: 't',
    channelData: [new Float32Array(60_000)],
    sampleRate: 48000,
    offsetSamples: 0,
    durationSamples: 60_000,
  });
  const register = (chunkIndex: number) =>
    orch.registerCanvas({
      canvasId: `c-ch0-chunk${chunkIndex}`,
      canvas: {} as OffscreenCanvas,
      clipId: 'c',
      trackId: 't',
      channelIndex: 0,
      chunkIndex,
      get globalPixelOffset() {
        return clip.left + chunkIndex * 1000;
      },
      widthPx: 1000,
      heightPx: 50,
    } satisfies CanvasRegistration);
  for (let chunkIndex = 0; chunkIndex < 6; chunkIndex++) register(chunkIndex);
  const drawn = () =>
    mockPool.renderChunks.mock.calls.map(([{ canvasIds }]) =>
      (canvasIds as string[]).map((id) => Number(id.replace('c-ch0-chunk', '')))
    );
  return { orch, mockPool, clip, register, drawn };
}

describe('SpectrogramOrchestrator: a clip that has moved (#1031)', () => {
  afterEach(() => vi.restoreAllMocks());

  it('draws the chunks first that are on screen at the place the clip was moved to', async () => {
    const { orch, mockPool, clip, drawn } = setup();
    orch.setViewport(showing(0));
    await settle();
    expect(drawn()).toEqual([[0], [1, 2, 3, 4, 5]]);
    mockPool.renderChunks.mockClear();

    clip.left = 3000;
    orch.setViewport({ ...showing(4000), samplesPerPixel: 20 }); // every chunk again
    await settle();
    expect(drawn()).toEqual([[1], [0], [2, 3, 4, 5]]);
  });

  it('begins again when a move brings a chunk on screen that waits behind the others', async () => {
    const { orch, mockPool, clip, drawn } = setup();
    // The FFT of the chunks off screen is under way.
    mockPool.computeFFT.mockResolvedValueOnce({ cacheKey: 'k' }).mockImplementationOnce(
      () => new Promise(() => {}) // the worker drops it at `abortGeneration`
    );
    orch.setViewport(showing(0));
    await settle();
    expect(drawn()).toEqual([[0]]);
    const aborts = mockPool.abortGeneration.mock.calls.length;

    clip.left = -2000;
    orch.setViewport(showing(0));
    expect(mockPool.abortGeneration).toHaveBeenCalledTimes(aborts + 1);
    // Asked again before the pass has begun: once is enough.
    orch.setViewport(showing(0));
    expect(mockPool.abortGeneration).toHaveBeenCalledTimes(aborts + 1);
  });

  it('begins again for a chunk of the buffer too', async () => {
    const { orch, mockPool, clip } = setup();
    // The FFT of chunks 1 and 2, just past the screen, is under way. It goes on
    // when it is of what the move shows.

    mockPool.computeFFT
      .mockResolvedValueOnce({ cacheKey: 'k' })
      .mockImplementation(() => new Promise(() => {}));
    orch.setViewport({ ...showing(0), bufferEndPx: 3000 });
    await settle();
    const aborts = mockPool.abortGeneration.mock.calls.length;

    clip.left = -1000;
    orch.setViewport({ ...showing(0), bufferEndPx: 3000 });
    expect(mockPool.abortGeneration).toHaveBeenCalledTimes(aborts);
    clip.left = -3000;
    orch.setViewport({ ...showing(0), bufferEndPx: 3000 });
    expect(mockPool.abortGeneration).toHaveBeenCalledTimes(aborts + 1);
  });

  it('draws that chunk first then, and none a second time', async () => {
    const { orch, mockPool, clip, drawn } = setup();
    let release = () => {};
    mockPool.computeFFT
      .mockResolvedValueOnce({ cacheKey: 'k' })
      .mockImplementationOnce(
        () => new Promise((resolve) => (release = () => resolve({ cacheKey: 'k' })))
      );
    orch.setViewport(showing(0));
    await settle();
    clip.left = -2000;
    orch.setViewport(showing(0));
    release();
    await settle();
    expect(drawn()).toEqual([[0], [2], [1], [3, 4, 5]]);
  });

  it('draws nothing again for a move once its chunks are drawn', async () => {
    const { orch, mockPool, clip } = setup();
    orch.setViewport(showing(0));
    await settle();
    mockPool.renderChunks.mockClear();

    clip.left = -2000;
    orch.setViewport(showing(0));
    await settle();
    expect(mockPool.renderChunks).not.toHaveBeenCalled();
  });

  it('goes on when what waits is still off screen, or gone', async () => {
    const { orch, mockPool, clip } = setup();
    mockPool.computeFFT
      .mockResolvedValueOnce({ cacheKey: 'k' })
      .mockImplementation(() => new Promise(() => {}));
    orch.setViewport(showing(0));
    await settle();
    const aborts = mockPool.abortGeneration.mock.calls.length;

    clip.left = 500; // chunk 0 is still the only one on screen
    orch.setViewport(showing(0));
    orch.unregisterCanvas('c-ch0-chunk2');
    clip.left = -2000; // where chunk 2 was
    orch.setViewport(showing(0));
    expect(mockPool.abortGeneration).toHaveBeenCalledTimes(aborts);
  });

  it('a chunk registered after the move keeps the layout contract', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { orch, clip, register } = setup();
    orch.unregisterCanvas('c-ch0-chunk5');
    clip.left = 3000;
    register(5);
    expect(warn).not.toHaveBeenCalled();
  });
});
