import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ONE_BY_ONE, makeOrchestratorWithMockPool } from './helpers/orchestratorTestUtils';

/**
 * A canvas whose clip has no audio: removed while a pass that has begun still comes to
 * the canvas, or not there yet. Nothing is drawn and nothing is said, and the track does
 * not wait for it; the audio that comes is drawn.
 */

let warn: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  warn.mockRestore();
});
const clip = (clipId: string) => ({
  clipId,
  trackId: 't1',
  channelData: [new Float32Array(48000)],
  sampleRate: 48000,
  offsetSamples: 0,
  durationSamples: 48000,
});

const canvas = (clipId: string) => ({
  canvasId: `${clipId}-ch0-chunk0`,
  canvas: {} as OffscreenCanvas,
  clipId,
  trackId: 't1',
  channelIndex: 0,
  chunkIndex: 0,
  globalPixelOffset: 0,
  widthPx: 1000,
  heightPx: 100,
});

/** Two clips; the pass waits in the computation of the first. */
async function passInFirstClip() {
  const { orch, mockPool } = makeOrchestratorWithMockPool(ONE_BY_ONE);
  const answers: Array<() => void> = [];
  mockPool.computeFFT.mockImplementation(
    () => new Promise((resolve) => answers.push(() => resolve({ cacheKey: 'k' })))
  );
  for (const clipId of ['a', 'b']) {
    orch.registerClip(clip(clipId));
    orch.registerCanvas(canvas(clipId));
  }
  orch.setViewport({
    visibleStartPx: 0,
    visibleEndPx: 1000,
    bufferStartPx: 0,
    bufferEndPx: 1000,
    samplesPerPixel: 48,
    sampleRate: 48000,
  });
  await vi.waitFor(() => expect(answers).toHaveLength(1));
  const ready: string[] = [];
  orch.addEventListener('viewport-ready', (e) =>
    ready.push((e as CustomEvent<{ trackId: string }>).detail.trackId)
  );
  return { orch, mockPool, ready, answer: () => answers.shift()!() };
}
const settled = () => new Promise((resolve) => setTimeout(resolve, 20));

it.each(['the clip first', 'its canvas first'])('a removed clip: %s', async (order) => {
  const { orch, mockPool, ready, answer } = await passInFirstClip();
  if (order === 'its canvas first') orch.unregisterCanvas('b-ch0-chunk0');
  orch.unregisterClip('b');
  answer();
  await settled();
  expect(mockPool.renderChunks).toHaveBeenCalledTimes(1);
  expect(ready).toEqual(['t1']);
  expect(warn).not.toHaveBeenCalled();
  orch.dispose();
});

it('a clip without audio yet: it is drawn when that comes, and the track told of again', async () => {
  const { orch, mockPool, ready, answer } = await passInFirstClip();
  orch.registerCanvas(canvas('late'));
  orch.unregisterClip('b');
  answer();
  await settled();
  expect(mockPool.computeFFT).toHaveBeenCalledTimes(1);
  expect(ready).toEqual(['t1']);

  orch.registerClip(clip('late'));
  await settled();
  expect(mockPool.computeFFT).toHaveBeenCalledTimes(2);
  expect(ready).toEqual(['t1']);
  answer();
  await settled();
  expect(mockPool.renderChunks.mock.lastCall![0].canvasIds).toEqual(['late-ch0-chunk0']);
  expect(ready).toEqual(['t1', 't1']);
  expect(warn).not.toHaveBeenCalled();
  orch.dispose();
});

it('a new look leaves the canvas of a removed clip as it is', async () => {
  const { orch, mockPool, answer } = await passInFirstClip();
  answer();
  await settled();
  answer();
  await settled();
  orch.unregisterClip('b');
  mockPool.computeFFT.mockClear();
  orch.setColorMap('magma');
  await settled();
  expect(mockPool.computeFFT).toHaveBeenCalledTimes(1);
  orch.dispose();
});
