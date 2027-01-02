import type { ViewportState } from '../../src/orchestrator/registrations';
import { SpectrogramAbortError } from '../../src/worker';
import {
  ONE_BY_ONE,
  clipOfAudio,
  makeOrchestratorWithMockPool,
  settle,
} from './orchestratorTestUtils';

/** 1000 px on screen from 0, and a buffer up to `bufferEnd`. */
export const showing = (bufferEndPx = 1000, from = 0): ViewportState => ({
  visibleStartPx: from,
  visibleEndPx: from + 1000,
  bufferStartPx: from,
  bufferEndPx: from + bufferEndPx,
  samplesPerPixel: 10,
});

interface Clip {
  left: number;
  chunks: number;
  /** Without one: the first letter of the clip's id. */
  track?: string;
  /** 1 without it. */
  channels?: number;
}

/**
 * An orchestrator on a fake pool whose FFTs the test answers one by one. Clips by id:
 * `a1` is on track `a`. Each has `chunks` chunks from `left`, and new audio at each
 * `registerClip` that names none.
 */
export function setup(clips: Record<string, Clip>) {
  const { orch, mockPool } = makeOrchestratorWithMockPool(ONE_BY_ONE);
  const asked: Array<{ clipId: string; answer(): void; fail(err: Error): void }> = [];
  mockPool.computeFFT.mockImplementation(
    ({ clipId: audio }: { clipId: string }) =>
      new Promise((resolve, reject) =>
        asked.push({
          clipId: clipOfAudio(orch, audio)!,
          answer: () => resolve({ cacheKey: 'k' }),
          fail: reject,
        })
      )
  );
  // As the worker: a computation of an older generation is dropped.
  mockPool.abortGeneration.mockImplementation(() =>
    asked.splice(0).forEach(({ fail }) => fail(new SpectrogramAbortError()))
  );
  const trackOf = (clipId: string) => clips[clipId].track ?? clipId[0];
  const registerClip = (clipId: string, audio?: object) =>
    orch.registerClip({
      clipId,
      audio,
      trackId: trackOf(clipId),
      channelData: Array.from(
        { length: clips[clipId].channels ?? 1 },
        () => new Float32Array(60_000)
      ),
      sampleRate: 48000,
      offsetSamples: 0,
      durationSamples: 60_000,
    });
  const registerCanvas = (clipId: string, chunkIndex: number, channelIndex = 0) =>
    orch.registerCanvas({
      canvasId: `${clipId}-ch${channelIndex}-chunk${chunkIndex}`,
      canvas: {} as OffscreenCanvas,
      clipId,
      get trackId() {
        return trackOf(clipId);
      },
      channelIndex,
      chunkIndex,
      get globalPixelOffset() {
        return clips[clipId].left + chunkIndex * 1000;
      },
      widthPx: 1000,
      heightPx: 50,
    });
  for (const [clipId, { chunks, channels = 1 }] of Object.entries(clips)) {
    registerClip(clipId);
    for (let channel = 0; channel < channels; channel++) {
      for (let i = 0; i < chunks; i++) registerCanvas(clipId, i, channel);
    }
  }
  const events: string[] = [];
  for (const type of ['viewport-ready', 'viewport-error']) {
    orch.addEventListener(type, (e) =>
      events.push(`${type.slice(9)} ${(e as CustomEvent<{ trackId: string }>).detail.trackId}`)
    );
  }
  const draws = () =>
    mockPool.renderChunks.mock.calls.map(([{ canvasIds }]) =>
      (canvasIds as string[]).map((id) => id.replace('-ch0-chunk', ':')).join(' ')
    );
  return {
    orch,
    mockPool,
    clips,
    asked,
    events,
    draws,
    registerClip,
    registerCanvas,
    aborts: () => mockPool.abortGeneration.mock.calls.length,
    /** Answers the FFT under way, and lets the pass go on to the next. */
    async answer(count = 1) {
      for (let i = 0; i < count; i++) {
        asked.shift()!.answer();
        await settle();
      }
    },
    async answerAll() {
      while (asked.length > 0) {
        asked.shift()!.answer();
        await settle();
      }
    },
  };
}
