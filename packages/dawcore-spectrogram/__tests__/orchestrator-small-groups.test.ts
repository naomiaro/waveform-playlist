// Small groups of one tier go to the worker together, as many frames as it computes
// before it looks whether to stop.
import { afterEach, expect, it, vi } from 'vitest';
import { FRAMES_PER_YIELD, MAX_CACHED_FFTS } from '../src/computation/workerLimits';
import { SpectrogramAbortError } from '../src/worker';
import { clipOfAudio, makeOrchestratorWithMockPool, settle } from './helpers/orchestratorTestUtils';

const SAMPLES = 9600;

/** One clip of 9600 samples on a track of its own at each place, in px. */
function setup(lefts: Record<string, number>, hopSize = 96) {
  const { orch, mockPool } = makeOrchestratorWithMockPool({ fftSize: 256, hopSize });
  const held: Array<{ clipId: string; frames: number; answer(): void; fail(e: Error): void }> = [];
  mockPool.computeFFT.mockImplementation(
    ({ clipId, sampleRange: { start, end } }) =>
      new Promise((resolve, reject) =>
        held.push({
          clipId: clipOfAudio(orch, clipId)!,
          frames: (end - start) / hopSize,
          answer: () => resolve({ cacheKey: clipId }),
          fail: reject,
        })
      )
  );
  mockPool.abortGeneration.mockImplementation(() =>
    held.splice(0).forEach(({ fail }) => fail(new SpectrogramAbortError()))
  );
  for (const clipId of Object.keys(lefts)) {
    orch.registerClip({
      clipId,
      trackId: `of ${clipId}`,
      channelData: [new Float32Array(SAMPLES)],
      sampleRate: 48000,
      offsetSamples: 0,
      durationSamples: SAMPLES,
    });
    orch.registerCanvas({
      canvasId: `${clipId}-ch0-chunk0`,
      canvas: {} as OffscreenCanvas,
      clipId,
      trackId: `of ${clipId}`,
      channelIndex: 0,
      chunkIndex: 0,
      get globalPixelOffset() {
        return lefts[clipId];
      },
      widthPx: SAMPLES / 10,
      heightPx: 50,
    });
  }
  const look = () =>
    orch.setViewport({
      visibleStartPx: 0,
      visibleEndPx: 1000,
      bufferStartPx: 0,
      bufferEndPx: 2000,
      samplesPerPixel: 10,
    });
  look();
  /** The clips of the FFTs at the worker. */
  const under = () => held.map(({ clipId }) => clipId);
  const answerAll = async () => {
    held.splice(0).forEach(({ answer }) => answer());
    await settle();
  };
  return { orch, mockPool, held, under, answerAll, lefts, look };
}

const places = (count: number, left: number, name = 'c') =>
  Object.fromEntries(Array.from({ length: count }, (_, i) => [`${name}${i}`, left]));

afterEach(() => {
  vi.restoreAllMocks();
});

it('go eight at once, half of what the worker keeps', async () => {
  const { under, answerAll } = setup(places(10, 0));
  await settle();
  expect(under()).toEqual(['c0', 'c1', 'c2', 'c3', 'c4', 'c5', 'c6', 'c7']);
  expect(under()).toHaveLength(MAX_CACHED_FFTS / 2);
  await answerAll();
  expect(under()).toEqual(['c8', 'c9']);
});

it('together are no more frames than the worker computes before it looks whether to stop', async () => {
  const { held, under, answerAll } = setup(places(5, 0), 12);
  await settle();
  const frames = held.map((fft) => fft.frames);
  const all = frames.reduce((sum, n) => sum + n, 0);
  expect(all).toBeLessThanOrEqual(FRAMES_PER_YIELD);
  // And one more would be.
  expect(all + frames[0]).toBeGreaterThan(FRAMES_PER_YIELD);
  const inOrder: string[] = [];
  while (held.length > 0) {
    inOrder.push(...under());
    await answerAll();
  }
  expect(inOrder).toEqual(['c0', 'c1', 'c2', 'c3', 'c4']);
});

it('a large group goes alone, and no other comes with it', async () => {
  const { held, under } = setup(places(2, 0), 4);
  await settle();
  expect(under()).toEqual(['c0']);
  expect(held[0].frames).toBeGreaterThan(FRAMES_PER_YIELD);
});

it('what is on screen does not wait for what is not', async () => {
  const { under, answerAll } = setup({ far: 9000, near: 1500, here: 0, there: 10 });
  await settle();
  expect(under()).toEqual(['here', 'there']);
  await answerAll();
  expect(under()).toEqual(['near']);
  await answerAll();
  expect(under()).toEqual(['far']);
});

it('all of them stop for one that comes on screen, and are drawn after it, each once', async () => {
  const { mockPool, under, answerAll, lefts, look } = setup(places(10, 9000));
  await settle();
  expect(under()).not.toContain('c9');
  mockPool.abortGeneration.mockClear();
  lefts.c9 = 0;
  look();
  await settle();
  expect(mockPool.abortGeneration).toHaveBeenCalledTimes(1);
  expect(under()).toEqual(['c9']);
  for (let i = 0; i < 3; i++) await answerAll();
  const drawn = mockPool.renderChunks.mock.calls.map(([{ canvasIds }]) => canvasIds[0]);
  expect(drawn).toHaveLength(10);
  expect(new Set(drawn).size).toBe(10);
});

it('one that fails leaves the others drawn, and only its track is told of the error', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  const { orch, mockPool, held, answerAll } = setup(places(3, 0));
  const told: string[] = [];
  for (const type of ['viewport-ready', 'viewport-error'])
    orch.addEventListener(type, (e) =>
      told.push(`${type} ${(e as CustomEvent<{ trackId: string }>).detail.trackId}`)
    );
  await settle();
  held.splice(1, 1)[0].fail(new Error('no'));
  await answerAll();
  expect(mockPool.renderChunks).toHaveBeenCalledTimes(2);
  expect(told.sort()).toEqual([
    'viewport-error of c1',
    'viewport-ready of c0',
    'viewport-ready of c2',
  ]);
});
