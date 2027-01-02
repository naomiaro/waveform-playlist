// Random steps of an editor: whatever happens in between, each canvas that is registered
// at the end shows its clip's audio, its track's look and the scale there are then, each
// of them was told that it is drawn, and each track that it is ready. And nothing is kept
// of a canvas that is gone.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SpectrogramAbortError } from '../src/worker';
import type { ColorMapValue } from '@waveform-playlist/core';
import { getColorMap } from '../src/computation';
import { makeOrchestratorWithMockPool } from './helpers/orchestratorTestUtils';

/** mulberry32 */
function randomFrom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const TRACKS = ['a', 'b', 'c'];
const CLIPS = ['a1', 'a2', 'b1', 'c1'];
const MAPS: ColorMapValue[] = ['viridis', 'magma', 'grayscale'];
const tick = () => new Promise((r) => setTimeout(r, 0));

async function play(seed: number): Promise<unknown[]> {
  const random = randomFrom(seed);
  const pick = <T>(from: readonly T[]) => from[Math.floor(random() * from.length)];
  const { orch, mockPool } = makeOrchestratorWithMockPool({
    fftSize: 256,
    // Groups that go to the workers one by one, a few at once, and eight.
    hopSize: [2, 24, 128][seed % 3],
  });

  const held: Array<{ key: string; answer: () => void; drop: () => void }> = [];
  const hold = <T>(key: string, value: T) =>
    new Promise<T>((resolve, reject) => {
      const entry = {
        key,
        answer: () => resolve(value),
        drop: () => reject(new SpectrogramAbortError()),
      };
      held.push(entry);
    });
  const dropIf = (is: (key: string) => boolean) => {
    for (let i = held.length - 1; i >= 0; i--) if (is(held[i].key)) held.splice(i, 1)[0].drop();
  };
  mockPool.abortGeneration.mockImplementation(() => dropIf(() => true));
  mockPool.unregisterAudioData.mockImplementation((key: string) => dropIf((k) => k === key));
  let ffts = 0;
  const fftOf = new Map<string, { audio: string; offset: number }>();
  mockPool.computeFFT.mockImplementation(({ clipId, offsetSamples }) => {
    const cacheKey = `fft-${++ffts}`;
    fftOf.set(cacheKey, { audio: clipId, offset: offsetSamples });
    return hold(clipId, { cacheKey });
  });
  const drawn = new Map<string, unknown>();
  const shows: Array<() => void> = [];
  mockPool.renderChunks.mockImplementation(async (params, _generation, show) => {
    const { cacheKey, canvasIds, colorLUT, devicePixelRatio, samplesPerPixel } = params;
    for (const id of canvasIds) {
      drawn.set(id, {
        ...fftOf.get(cacheKey),
        lut: String(colorLUT),
        devicePixelRatio,
        samplesPerPixel,
      });
    }
    shows.push(show);
  });

  // The model: what there is.
  const clips = new Map<string, { audio: object; offset: number; trackId: string; left: number }>();
  const maps = new Map<string, ColorMapValue>();
  const canvases = new Map<string, { clipId: string; offset: number; told: number }>();
  let shared: ColorMapValue = 'viridis';
  let [ratio, zoom, scrollLeft, count] = [1, 10, 0, 0];
  const keys = new Map<object, string>();
  const ready = new Set<string>();
  orch.addEventListener('viewport-ready', (e) =>
    ready.add((e as CustomEvent<{ trackId: string }>).detail.trackId)
  );

  const registerClip = (clipId: string) => {
    const { audio, offset, trackId } = clips.get(clipId)!;
    const sent = mockPool.registerAudioData.mock.calls;
    const before = sent.length;
    orch.registerClip({
      clipId,
      trackId,
      audio,
      channelData: [new Float32Array(90_000)],
      sampleRate: 48000,
      offsetSamples: offset,
      durationSamples: 60_000,
    });
    if (sent.length > before) keys.set(audio, sent[before][0]);
  };
  const audios = [{}, {}];
  const newClip = (clipId: string) => {
    const before = clips.get(clipId);
    clips.set(clipId, {
      audio: random() < 0.5 ? pick(audios) : {},
      offset: before?.offset ?? 0,
      trackId: before?.trackId ?? clipId[0],
      left: before?.left ?? Math.floor(random() * 6000),
    });
    registerClip(clipId);
  };
  const look = () =>
    orch.setViewport({
      visibleStartPx: scrollLeft,
      visibleEndPx: scrollLeft + 1000,
      bufferStartPx: scrollLeft - 1000,
      bufferEndPx: scrollLeft + 2000,
      samplesPerPixel: zoom,
    });

  const steps: Array<() => void | Promise<void>> = [
    () => newClip(pick(CLIPS)),
    () => {
      const clipId = pick([...clips.keys()]);
      if (clipId === undefined) return;
      const clip = clips.get(clipId)!;
      // A move, to another track too, or a trim whose canvases come after it.
      if (random() < 0.5) Object.assign(clip, { left: random() * 6000, trackId: pick(TRACKS) });
      else Object.assign(clip, { offset: Math.floor(random() * 100) * 10 });
      registerClip(clipId);
      look();
    },
    () => {
      const clipId = pick([...clips.keys()]);
      if (clipId === undefined || random() < 0.5) return;
      for (const [id, canvas] of canvases) {
        if (canvas.clipId !== clipId) continue;
        canvases.delete(id);
        orch.unregisterCanvas(id);
      }
      clips.delete(clipId);
      orch.unregisterClip(clipId);
    },
    () => {
      const clipId = pick([...clips.keys()]);
      if (clipId === undefined) return;
      const chunkIndex = Math.floor(random() * 6);
      const canvasId = `${clipId}-ch0-chunk${chunkIndex}@${++count}`;
      const canvas = { clipId, offset: clips.get(clipId)!.offset, told: 0 };
      canvases.set(canvasId, canvas);
      orch.registerCanvas({
        canvasId,
        canvas: {} as OffscreenCanvas,
        clipId,
        get trackId() {
          return clips.get(clipId)?.trackId ?? '';
        },
        channelIndex: 0,
        chunkIndex,
        get globalPixelOffset() {
          return (clips.get(clipId)?.left ?? 0) + chunkIndex * 1000;
        },
        widthPx: 1000,
        heightPx: 50,
        part: { offsetSamples: canvas.offset, durationSamples: 60_000 },
        onDrawn: () => void canvas.told++,
      });
    },
    () => {
      const id = pick([...canvases.keys()]);
      if (id === undefined) return;
      canvases.delete(id);
      orch.unregisterCanvas(id);
    },
    () => {
      scrollLeft = Math.floor(random() * 7000);
      look();
    },
    () => {
      if (random() < 0.5) orch.setColorMap((shared = pick(MAPS)));
      else {
        const trackId = pick(TRACKS);
        const own = random() < 0.3 ? undefined : pick(MAPS);
        if (own) maps.set(trackId, own);
        else maps.delete(trackId);
        orch.setTrackSettings(trackId, own ? { colorMap: own } : null);
      }
    },
    () => {
      if (random() < 0.5) orch.setDevicePixelRatio((ratio = pick([1, 1.5, 2])));
      else {
        zoom = pick([10, 20]);
        look();
      }
    },
    () => held.shift()?.answer(),
    () => shows.shift()?.(),
    tick,
  ];
  look();
  for (let i = 0; i < 60; i++) {
    await pick(steps)();
    if (random() < 0.5) await Promise.resolve();
  }

  let quiet = 0;
  while (quiet < 3) {
    const isBusy = held.length + shows.length > 0;
    held.splice(0).forEach(({ answer }) => answer());
    shows.splice(0).forEach((show) => show());
    await tick();
    quiet = isBusy ? 0 : quiet + 1;
  }
  const wrong: unknown[] = [];
  for (const [id, { clipId, offset, told }] of canvases) {
    const { audio, trackId } = clips.get(clipId)!;
    const map = maps.get(trackId) ?? shared;
    const wanted = {
      audio: keys.get(audio),
      offset,
      lut: String(new Uint8Array(getColorMap(map))),
      devicePixelRatio: ratio,
      samplesPerPixel: zoom,
    };
    const is = drawn.get(id) as typeof wanted | undefined;
    for (const field of Object.keys(wanted) as Array<keyof typeof wanted>) {
      if (is?.[field] !== wanted[field]) wrong.push({ seed, id, field });
    }
    if (told !== 1) wrong.push({ seed, id, told });
    if (!ready.has(trackId)) wrong.push({ seed, id, notReady: trackId });
  }
  type Kept = Pick<Set<{ canvasId: string }>, 'keys'>;
  const { done, shown, waiting, failed } = orch as unknown as Record<string, Kept>;
  const ids = (from: Kept) => Array.from(from.keys(), (c) => c.canvasId).sort();
  const kept = String([ids(done), ids(shown), ids(waiting), ids(failed)]);
  const registered = [...canvases.keys()].sort();
  if (kept !== String([registered, registered, [], []])) wrong.push({ seed, kept });
  const before = mockPool.computeFFT.mock.calls.length;
  look();
  await tick();
  if (mockPool.computeFFT.mock.calls.length !== before) wrong.push({ seed, again: true });
  orch.dispose();
  return wrong;
}

describe('SpectrogramOrchestrator: random steps', { timeout: 60_000 }, () => {
  afterEach(() => vi.restoreAllMocks());

  it('leave each canvas drawn with what there is at the end', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const wrong: unknown[] = [];
    for (let seed = 1; seed <= 300; seed++) wrong.push(...(await play(seed)));
    expect(wrong).toEqual([]);
    expect(warn).not.toHaveBeenCalled();
  });
});
