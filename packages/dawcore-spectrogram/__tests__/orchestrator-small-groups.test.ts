// Small groups of one tier go to the worker together, as long as they are little work.
import { afterEach, expect, it, vi } from 'vitest';
import type { SpectrogramConfig } from '@waveform-playlist/core';
import { MAX_CACHED_FFTS } from '../src/computation/workerLimits';
import { workOf, WORK_AT_ONCE } from '../src/orchestrator/group-requests';
import { SpectrogramAbortError } from '../src/worker';
import { clipOfAudio, makeOrchestratorWithMockPool, settle } from './helpers/orchestratorTestUtils';

const SAMPLES = 9600;

/** One clip of 9600 samples on a track of its own at each place, in px. */
function setup(lefts: Record<string, number>, config: SpectrogramConfig = {}) {
  const { orch, mockPool } = makeOrchestratorWithMockPool({ fftSize: 256, hopSize: 96, ...config });
  const held: Array<{ clipId: string; work: number; answer(): void; fail(e: Error): void }> = [];
  mockPool.computeFFT.mockImplementation(
    (request) =>
      new Promise((resolve, reject) =>
        held.push({
          clipId: clipOfAudio(orch, request.clipId)!,
          work: workOf(request),
          answer: () => resolve({ cacheKey: request.clipId }),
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

it('together are no more work than goes at once', async () => {
  const { held, under, answerAll } = setup(places(5, 0), { hopSize: 12 });
  await settle();
  const works = held.map((fft) => fft.work);
  const all = works.reduce((sum, n) => sum + n, 0);
  expect(works.length).toBeGreaterThan(1);
  expect(all).toBeLessThanOrEqual(WORK_AT_ONCE);
  // And one more would be.
  expect(all + works[0]).toBeGreaterThan(WORK_AT_ONCE);
  const inOrder: string[] = [];
  while (held.length > 0) {
    inOrder.push(...under());
    await answerAll();
  }
  expect(inOrder).toEqual(['c0', 'c1', 'c2', 'c3', 'c4']);
});

it.each<[string, SpectrogramConfig]>([
  ['many frames', { hopSize: 2 }],
  ['few frames of large FFTs', { fftSize: 8192, hopSize: 256, zeroPaddingFactor: 4 }],
])('a group of %s goes alone, and no other comes with it', async (_, config) => {
  const { held, under } = setup(places(2, 0), config);
  await settle();
  expect(under()).toEqual(['c0']);
  expect(held[0].work).toBeGreaterThan(WORK_AT_ONCE);
});

it('the work is the frames by the steps of an FFT, its zero padding included', () => {
  const of = (config: SpectrogramConfig) =>
    workOf({ config, sampleRange: { start: 1000, end: 11_240 } } as Parameters<typeof workOf>[0]);
  expect(of({ fftSize: 1024, hopSize: 256, zeroPaddingFactor: 1 })).toBe(40 * 1024 * 10);
  expect(of({ fftSize: 1024, zeroPaddingFactor: 4 })).toBe(40 * 4096 * 12);
  expect(of({})).toBe(20 * 4096 * 12);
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
