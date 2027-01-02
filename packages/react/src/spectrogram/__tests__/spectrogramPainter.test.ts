// #1031: a canvas that mounts or unmounts while spectrograms are drawn joins or
// leaves what waits. The draw under way goes on unless it holds up the screen,
// and what is drawn stays drawn, as in `<daw-editor>`'s orchestrator.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ClipTrack, SpectrogramCanvasRegistration } from '@waveform-playlist/core';
import { SpectrogramAbortError, type SpectrogramWorkerApi } from '@dawcore/spectrogram';
import { createAudioKeyOf } from '../audioRegistration';
import { CanvasRegistry } from '../canvasRegistry';
import { planPaint, type PaintSettings } from '../paintPlan';
import { SpectrogramPainter } from '../spectrogramPainter';

const RATE = 48000;
const makeBuffer = (numberOfChannels = 1) =>
  ({
    numberOfChannels,
    sampleRate: RATE,
    getChannelData: () => new Float32Array(1),
  }) as unknown as AudioBuffer;

/** The track `t-<id>` with the clip `<id>`, whose audio begins at 0 and is 10 s long. */
const makeTrack = (id: string, audioBuffer = makeBuffer(), fftSize = 2048): ClipTrack =>
  ({
    id: `t-${id}`,
    renderMode: 'spectrogram',
    spectrogramConfig: { fftSize },
    clips: [{ id, start: 0, duration: 10, offset: 0, sourceDuration: 10, audioBuffer }],
  }) as unknown as ClipTrack;

interface Fft {
  generation: number;
  samples: [offset: number, duration: number];
  resolve: () => void;
  reject: (error: Error) => void;
}

function setUp({ tracks = [makeTrack('a'), makeTrack('b')], left = {} as Record<string, number> }) {
  const screen = { scrollLeft: 0, clientWidth: 900 };
  const registry = new CanvasRegistry();
  const painter = new SpectrogramPainter(registry, () => null);
  const ffts: Fft[] = [];
  const draws: Array<{ chunks: string[]; zoom: number; samples: Fft['samples'] }> = [];
  const aborts: number[] = [];
  const byKey = new Map<string, Fft>();
  const api = {
    abortGeneration: (generation: number) => void aborts.push(generation),
    computeFFT: (params: { offsetSamples: number; durationSamples: number }, generation: number) =>
      new Promise((resolve, reject) => {
        const cacheKey = `fft-${byKey.size}`;
        const fft: Fft = {
          generation,
          samples: [params.offsetSamples, params.durationSamples],
          resolve: () => resolve({ cacheKey }),
          reject,
        };
        byKey.set(cacheKey, fft);
        ffts.push(fft);
      }),
    renderChunks: async (params: {
      canvasIds: string[];
      samplesPerPixel: number;
      cacheKey: string;
    }) => {
      const chunks = params.canvasIds.map((id) => id.replace('-ch0-chunk', ':'));
      const { samples } = byKey.get(params.cacheKey)!;
      draws.push({ chunks, zoom: params.samplesPerPixel, samples });
    },
  } as unknown as SpectrogramWorkerApi;
  const settings: PaintSettings = {
    tracks,
    registry,
    audioKeyOf: createAudioKeyOf(),
    config: undefined,
    colorMap: undefined,
    mono: false,
    samplesPerPixel: 100,
    viewSampleRate: RATE,
    devicePixelRatio: 1,
    leftOf: (clipId) => left[clipId] ?? 0,
    firstContainer: () => screen as unknown as HTMLElement,
  };
  const paint = (changed: Partial<PaintSettings> = {}) =>
    painter.paint(api, planPaint({ ...settings, ...changed }));
  const register = (place: string, parts: Partial<SpectrogramCanvasRegistration> = {}) => {
    const [clipId, chunk] = place.split(':');
    const channelIndex = parts.channelIndex ?? 0;
    registry.add({
      canvasId: idOf(place, channelIndex),
      canvas: {} as OffscreenCanvas,
      clipId,
      channelIndex,
      chunkIndex: Number(chunk),
      widthPx: 1000,
      heightPx: 80,
      ...parts,
    });
  };
  /** Ends an FFT, the latest asked for when none is given, and lets the painter go on. */
  const answer = async (fft = ffts[ffts.length - 1]) => {
    fft.resolve();
    await tick();
  };
  /** Answers what is asked for until two rounds in a row ask for nothing (one can be an idle wait). */
  const finish = async () => {
    for (let quiet = 0; quiet < 2; ) {
      const asked = ffts.length;
      if (asked > 0) ffts[asked - 1].resolve();
      await tick();
      quiet = ffts.length === asked ? quiet + 1 : 0;
    }
  };
  const drawn = () => draws.map(({ chunks }) => chunks.join());
  return {
    ...{ screen, registry, painter, ffts, draws, aborts, api },
    ...{ paint, register, answer, finish, drawn },
  };
}
const idOf = (place: string, channel = 0) => place.replace(':', `-ch${channel}-chunk`);
const tick = () => new Promise((resolve) => setTimeout(resolve, 0)).then(() => undefined);

let idle: Array<() => void> | null;
beforeEach(() => {
  idle = null;
  vi.stubGlobal('requestIdleCallback', (callback: () => void) =>
    idle ? idle.push(callback) : setTimeout(callback, 0)
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('SpectrogramPainter: a canvas that mounts', () => {
  it('joins what waits: the FFT under way goes on, and nothing is drawn twice', async () => {
    const { register, paint, answer, finish, drawn, ffts, aborts } = setUp({});
    register('a:0');
    register('b:1');
    paint();
    await answer(); // a:0; the FFT of b:1, off screen, is under way
    register('a:1');
    paint();
    await finish();
    expect(drawn()).toEqual(['a:0', 'b:1', 'a:1']);
    expect(ffts).toHaveLength(3);
    expect(aborts).toEqual([]);
  });

  it('on screen: an FFT off screen stops for it, and is asked for again after it', async () => {
    const { register, paint, answer, finish, drawn, ffts, aborts } = setUp({});
    register('a:0');
    register('a:1');
    paint();
    await answer(); // a:0; the FFT of a:1 is under way
    register('b:0');
    paint();
    expect(aborts).toEqual([ffts[1].generation + 1]);
    ffts[1].reject(new SpectrogramAbortError());
    await finish();
    expect(drawn()).toEqual(['a:0', 'b:0', 'a:1']);
  });

  it('on screen: an FFT that is for the screen goes on', async () => {
    const { register, paint, finish, drawn, aborts } = setUp({});
    register('a:0');
    paint();
    register('b:0');
    paint();
    await finish();
    expect(drawn()).toEqual(['a:0', 'b:0']);
    expect(aborts).toEqual([]);
  });

  it('on screen: it does not wait for an idle page, as the rest does', async () => {
    idle = [];
    const { register, paint, answer, drawn, ffts } = setUp({});
    register('a:3');
    paint();
    expect(idle).toHaveLength(1);
    register('b:3');
    paint();
    await tick();
    expect(ffts).toEqual([]);
    register('b:0');
    paint();
    await tick();
    await answer();
    expect(drawn()).toEqual(['b:0']);
  });

  it('on screen: it does not wait either after a pass that was stopped in such a wait', async () => {
    idle = [];
    const { register, paint, painter, answer, drawn } = setUp({});
    register('a:3');
    paint();
    painter.abort();
    paint();
    idle[0](); // of the pass that was stopped
    register('b:0');
    paint();
    await tick();
    await answer();
    expect(drawn()).toEqual(['b:0']);
  });

  it('after all is drawn, is the only one drawn', async () => {
    const { register, paint, finish, drawn } = setUp({});
    register('a:0');
    paint();
    await finish();
    register('b:0');
    paint();
    await finish();
    expect(drawn()).toEqual(['a:0', 'b:0']);
  });

  it('is not drawn at the zoom of before, when it comes ahead of the new one', async () => {
    const { register, paint, painter, answer, finish, draws, screen, registry } = setUp({});
    register('a:0');
    register('b:1');
    register('b:3');
    paint();
    await answer(); // a:0; the FFT of b:1 is under way
    registry.remove(idOf('a:0'));
    for (const place of ['a:0', 'a:3']) register(place); // as the view does for a new zoom
    screen.scrollLeft = 3000;
    painter.stopForScreen(); // for b:3
    await finish();
    paint({ samplesPerPixel: 200 });
    await finish();
    expect(draws.map(({ chunks, zoom }) => [chunks.join(), zoom])).toEqual([
      ['a:0', 100],
      ['b:3', 100],
      ['b:1', 100],
      ['a:3', 200],
      ['a:0', 200],
    ]);
  });
});

describe('SpectrogramPainter: a canvas that unmounts', () => {
  let warn: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  });
  afterEach(() => expect(warn).not.toHaveBeenCalled());

  it('leaves what waits at once, and the FFT under way goes on', async () => {
    const { register, paint, registry, finish, drawn, aborts, ffts } = setUp({});
    register('a:0');
    register('b:0');
    register('b:1');
    paint();
    registry.remove(idOf('b:0'));
    await finish(); // before the provider has seen it
    expect(drawn()).toEqual(['a:0', 'b:1']);
    expect(ffts).toHaveLength(2);
    expect(aborts).toEqual([]);
  });

  it('while its FFT runs is not drawn, and the others of that FFT are', async () => {
    const { register, paint, registry, finish, drawn } = setUp({ left: { a: -600 } });
    register('a:0');
    register('a:1');
    paint();
    registry.remove(idOf('a:0'));
    paint();
    await finish();
    expect(drawn()).toEqual(['a:1']);
  });

  it('no longer makes its FFT one for the screen', async () => {
    const { register, paint, registry, finish, drawn, aborts } = setUp({});
    register('a:0');
    paint();
    registry.remove(idOf('a:0'));
    register('b:0');
    paint();
    expect(aborts).toHaveLength(1);
    await finish();
    expect(drawn()).toEqual(['b:0']);
  });

  it('with all others of its FFT leaves nothing to draw with it', async () => {
    const { register, paint, registry, finish, drawn } = setUp({});
    register('a:0');
    register('b:0');
    paint();
    registry.remove(idOf('a:0'));
    await finish();
    expect(drawn()).toEqual(['b:0']);
  });

  it('and one in its place under its id, of another part, is drawn from that part', async () => {
    const { register, paint, registry, answer, finish, draws, ffts } = setUp({});
    register('a:0', { offsetSamples: 0, durationSamples: 90_000 });
    register('b:0');
    paint();
    registry.remove(idOf('a:0'));
    register('a:0', { offsetSamples: 480, durationSamples: 80_000 });
    await answer(ffts[0]);
    expect(draws).toEqual([]);
    paint();
    await finish();
    expect(draws.filter((d) => d.chunks.includes('a:0')).map((d) => d.samples)).toEqual([
      [480, 80_000],
    ]);
  });
});

describe('SpectrogramPainter: canvases of a clip', () => {
  it('on a track drawn as a waveform are not drawn, as when its mode has just changed', async () => {
    const tracks = [{ ...makeTrack('a'), renderMode: 'waveform' as const }, makeTrack('b')];
    const { register, paint, finish, drawn } = setUp({ tracks });
    register('a:0');
    register('b:0');
    paint();
    await finish();
    expect(drawn()).toEqual(['b:0']);
  });

  it('are drawn each for the part it registered with, one channel ahead of the other too', async () => {
    const { register, paint, finish, draws } = setUp({ tracks: [makeTrack('a', makeBuffer(2))] });
    register('a:0', { channelIndex: 0, offsetSamples: 480, durationSamples: 80_000 });
    register('a:0', { channelIndex: 1, offsetSamples: 0, durationSamples: 90_000 });
    register('a:1', { channelIndex: 1, offsetSamples: 0, durationSamples: 90_000 });
    paint();
    await finish();
    expect(draws.map(({ chunks, samples }) => [chunks.join(), samples])).toEqual([
      ['a:0', [480, 80_000]],
      ['a-ch1-chunk0', [0, 90_000]],
      ['a-ch1-chunk1', [0, 90_000]],
    ]);
  });

  const segments = [{ start: 0, end: 90_000, pixelStart: 0, pixelEnd: 1000 }];
  it.each([
    ['offset', { offsetSamples: 480 }],
    ['duration', { durationSamples: 80_000 }],
    ['stretches', { segments }],
  ])('have an FFT of their own for another %s', async (_, other) => {
    const { register, paint, finish, ffts } = setUp({ tracks: [makeTrack('a', makeBuffer(2))] });
    register('a:0', { channelIndex: 0, offsetSamples: 0, durationSamples: 90_000 });
    register('a:0', { channelIndex: 1, offsetSamples: 0, durationSamples: 90_000, ...other });
    paint();
    await finish();
    expect(ffts).toHaveLength(2);
  });

  it('of one view have their element measured once, however many clips there are', async () => {
    const measured = async (ids: string[]) => {
      const { register, paint, finish } = setUp({ tracks: ids.map((id) => makeTrack(id)) });
      const getScrollContainer = vi.fn(() => null);
      for (const id of ids) register(`${id}:0`, { getScrollContainer });
      paint();
      const { length } = getScrollContainer.mock.calls;
      await finish();
      return length;
    };
    expect(await measured(['a', 'b', 'c', 'd'])).toBe(await measured(['a']));
  });

  it('of the same part share one FFT over the channels, in any order of registration', async () => {
    const { register, paint, finish, drawn, ffts } = setUp({
      tracks: [makeTrack('a', makeBuffer(2))],
      left: { a: -600 },
    });
    register('a:1', { channelIndex: 1 });
    register('a:0', { channelIndex: 1 });
    register('a:0', { channelIndex: 0 });
    paint();
    await finish();
    expect(ffts).toHaveLength(1);
    expect(new Set(drawn())).toEqual(new Set(['a:0', 'a-ch1-chunk0,a-ch1-chunk1']));
  });
});

describe('SpectrogramPainter: a clip drawn again', () => {
  it('stops the FFT under way when that is of it, and not when it is of another', async () => {
    const { register, paint, painter, registry, finish, drawn, aborts } = setUp({});
    register('a:0');
    register('b:0');
    paint();
    painter.redraw([registry.canvasOf(idOf('b:0'))!]);
    paint();
    expect(aborts).toEqual([]);
    painter.redraw([registry.canvasOf(idOf('a:0'))!]);
    expect(aborts).toHaveLength(1);
    paint();
    await finish();
    expect(drawn()).toEqual(['a:0', 'b:0']);
    painter.redraw([registry.canvasOf(idOf('a:0'))!]);
    paint();
    await finish();
    expect(drawn()).toEqual(['a:0', 'b:0', 'a:0']);
  });

  it('is not done by a draw that ends after the stop', async () => {
    const { register, paint, painter, registry, ffts, answer, finish, drawn } = setUp({});
    register('a:0');
    paint();
    painter.redraw([registry.canvasOf(idOf('a:0'))!]);
    paint();
    await answer(ffts[0]); // the old look, too late
    expect(drawn()).toEqual([]);
    await answer(ffts[1]);
    await finish();
    expect(drawn()).toEqual(['a:0']);
  });
});

describe('SpectrogramPainter: a draw that ends after a stop', () => {
  it('for a new look does not count as one of that look', async () => {
    const made = setUp({});
    const { register, paint, painter, registry, api, answer, finish, screen, drawn } = made;
    register('a:0');
    register('b:3');
    paint();
    let end = () => {};
    const draw = vi.spyOn(api, 'renderChunks');
    draw.mockImplementationOnce(() => new Promise((resolve) => (end = () => resolve())));
    await answer(); // the draw of a:0 is under way
    painter.redraw(registry.canvases());
    screen.scrollLeft = 3000; // b:3 is first
    paint();
    end();
    await finish();
    expect(drawn()).toEqual(['b:3', 'a:0']);
  });

  it('calls `onDrawn` once in all', async () => {
    const { register, paint, painter, registry, finish } = setUp({});
    const onDrawn = vi.fn();
    register('a:0', { onDrawn });
    paint();
    await finish();
    painter.redraw(registry.canvases());
    paint();
    await finish();
    expect(onDrawn).toHaveBeenCalledTimes(1);
  });
});

describe('SpectrogramPainter: a clip that fails', () => {
  async function failFirst() {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const made = setUp({});
    made.register('a:0');
    made.register('a:1');
    made.register('b:0');
    made.paint();
    made.ffts[0].reject(new Error('boom'));
    await tick();
    return { ...made, warn };
  }

  it('leaves its rest, and nothing tries it again by itself', async () => {
    const { finish, drawn, ffts, warn } = await failFirst();
    await finish();
    expect(drawn()).toEqual(['b:0']);
    expect(ffts).toHaveLength(2);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('is tried again after the others, once, when a canvas has mounted since', async () => {
    const { register, paint, answer, ffts, drawn, finish, warn } = await failFirst();
    register('b:1');
    paint();
    await answer(); // b:0
    await answer(); // b:1
    expect(drawn()).toEqual(['b:0', 'b:1']);
    ffts[3].reject(new Error('boom'));
    await tick();
    await finish();
    expect(ffts).toHaveLength(4);
    expect(warn).toHaveBeenCalledTimes(2);
  });

  it('and has new audio is next again, before what is off screen', async () => {
    const { register, paint, painter, registry, answer, finish, drawn } = await failFirst();
    register('b:1');
    painter.redraw(registry.canvases().filter(({ clipId }) => clipId === 'a'));
    paint();
    await answer(); // b:0
    await finish();
    expect(drawn()).toEqual(['b:0', 'a:0', 'a:1', 'b:1']);
  });

  it('is tried again by a canvas that mounts when the others are drawn', async () => {
    const { register, paint, finish, drawn } = await failFirst();
    await finish();
    register('b:1');
    paint();
    await finish();
    expect(drawn()).toEqual(['b:0', 'a:0', 'a:1', 'b:1']);
  });
});

describe('SpectrogramPainter: the next pool', () => {
  it('draws what the one before left, when no FFT of that is answered', async () => {
    const { register, paint, painter, registry, finish, drawn } = setUp({});
    register('a:3');
    paint();
    await tick(); // off screen: the FFT is asked for when the page is idle
    await tick();
    painter.abort();
    registry.remove(idOf('a:3'));
    register('a:3');
    paint();
    await finish();
    expect(drawn()).toEqual(['a:3']);
  });

  it('is the only one asked when the one before went while the page was not idle', async () => {
    idle = [];
    const { register, paint, painter, ffts } = setUp({});
    register('a:3');
    register('b:3');
    paint();
    painter.abort();
    paint();
    idle.splice(0).forEach((callback) => callback());
    await tick();
    expect(ffts).toHaveLength(1);
  });
});

it('SpectrogramPainter: random mounts, unmounts and scrolls draw each canvas once', async () => {
  const wrong: unknown[] = [];
  for (let seed = 1; seed <= 60; seed++) {
    let state = seed;
    const random = (below: number) => {
      state = (state * 1103515245 + 12345) & 0x7fffffff;
      return Math.floor((state / 0x80000000) * below);
    };
    const made = setUp({ left: { b: 700 } });
    const { register, registry, paint, painter, screen, ffts, finish, draws } = made;
    const count = new Map<string, number>();
    const seen = () => {
      for (const { chunks } of draws.splice(0)) {
        for (const chunk of chunks) count.set(chunk, (count.get(chunk) ?? 0) + 1);
      }
    };
    for (let step = 0; step < 30; step++) {
      const place = `${'ab'[random(2)]}:${random(6)}`;
      const isThere = registry.canvasOf(idOf(place)) !== undefined;
      const act = random(4);
      if (act === 0 && !isThere) {
        register(place);
        count.delete(place);
        paint();
      } else if (act === 1 && isThere) {
        registry.remove(idOf(place));
        if (random(2)) paint();
      } else if (act === 2) {
        screen.scrollLeft = random(5) * 1000;
        document.dispatchEvent(new Event('scroll'));
      } else if (ffts.length > 0) {
        ffts[random(ffts.length)].resolve();
      }
      await tick();
      seen();
    }
    paint();
    for (const fft of ffts) fft.resolve();
    await finish();
    seen();
    const bad = registry.canvases().filter(({ canvasId }) => {
      const place = canvasId.replace('-ch0-chunk', ':');
      return count.get(place) !== 1;
    });
    if (bad.length > 0) wrong.push({ seed, bad: bad.map(({ canvasId }) => canvasId) });
    painter.abort();
  }
  expect(wrong).toEqual([]);
}, 30_000);
