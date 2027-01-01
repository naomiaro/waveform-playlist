// #812: the view draws a clip for a range of its audio the tracks may not have
// yet (a trim being dragged), and its canvases register with that range. The
// provider renders each clip for the range its canvases registered with, and
// for the track's clip when a registration has none.
//
// The provider with a fake worker pool (what the worker is asked to compute and
// draw is recorded) and the four provider hooks it reads, faked.
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, act, cleanup } from '@testing-library/react';
import { beatsAxis } from '@waveform-playlist/core';
import { MusicalTimeContext } from '../../ui/index';
import type {
  ClipTrack,
  AudioClip,
  SpectrogramCanvasRegistration,
  TimelineAxis,
} from '@waveform-playlist/core';

const fake = vi.hoisted(() => ({
  arrangement: { updateTrack() {} },
  timeline: { tracks: [] as unknown[], isReady: true },
  integration: null as null | {
    registerSpectrogramCanvas: (reg: SpectrogramCanvasRegistration) => void;
    unregisterSpectrogramCanvas: (canvasId: string) => void;
  },
  computeFFT: [] as Array<{ offsetSamples: number; durationSamples: number }>,
  renderChunks: [] as Array<{ canvasIds: string[] }>,
  /** The sample of each column of the last draw, per canvas. */
  columnSamples: undefined as undefined | Float64Array[],
  /** Holds each draw until the test lets it go. */
  holdDraw: null as null | (() => Promise<void>),
  registerCanvas: [] as string[],
  scrollContainers: [] as HTMLElement[],
  view: { mono: false, sampleRate: 48000 },
  zoom: { samplesPerPixel: 100 },
  /** Another axis than even time at that zoom. */
  axis: undefined as TimelineAxis | undefined,
  /** The samples of a pixel in the last draw. */
  drawnZoom: 0,
}));

vi.mock('@dawcore/spectrogram', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@dawcore/spectrogram')>();
  return {
    ...actual,
    createSpectrogramWorkerPool: () => {
      const audio = new Set<string>();
      return {
        registerAudioData(key: string) {
          audio.add(key);
        },
        unregisterAudioData(key: string) {
          audio.delete(key);
        },
        registeredAudioClipIds: () => [...audio],
        abortGeneration() {},
        registerCanvas(canvasId: string) {
          fake.registerCanvas.push(canvasId);
        },
        unregisterCanvas() {},
        async computeFFT(params: { offsetSamples: number; durationSamples: number }) {
          fake.computeFFT.push({
            offsetSamples: params.offsetSamples,
            durationSamples: params.durationSamples,
          });
          return { cacheKey: `key-${fake.computeFFT.length}` };
        },
        async renderChunks(params: {
          canvasIds: string[];
          columnSamples?: Float64Array[];
          samplesPerPixel: number;
        }) {
          fake.drawnZoom = params.samplesPerPixel;
          fake.columnSamples = params.columnSamples;
          fake.renderChunks.push({ canvasIds: params.canvasIds });
          await fake.holdDraw?.();
        },
        terminate() {},
      };
    },
  };
});

vi.mock('../../index', () => ({
  SpectrogramIntegrationContext: ({
    value,
    children,
  }: {
    value: typeof fake.integration;
    children: React.ReactNode;
  }) => {
    fake.integration = value;
    return children;
  },
  usePlaybackControls: () => ({ getScrollContainers: () => fake.scrollContainers }),
  useAudioSettings: () => fake.view,
  useTimelineAxis: () => fake.axis ?? evenTime(fake.zoom.samplesPerPixel, fake.view.sampleRate),
  useTimeline: () => fake.timeline,
  // One object, as the real hook returns.
  useArrangement: () => fake.arrangement,
}));
// SpectrogramProvider reads the WebAudioProvider-only hooks from the
// `/web-audio` entry (#892): the same fake.
vi.mock('../../web-audio', async () => import('../../index'));

import { SpectrogramProvider } from '../SpectrogramProvider';
import { evenTime } from './helpers/evenTime';

const SAMPLE_RATE = 48000;

/**
 * The clip's one buffer: a trim, an undo and a redo keep the clip's audio (a
 * new buffer under the clip's id is drawn again, #1003).
 */
const audioBuffer = {
  numberOfChannels: 1,
  sampleRate: SAMPLE_RATE,
  getChannelData: () => new Float32Array(SAMPLE_RATE * 4),
} as unknown as AudioBuffer;

/** A track of one clip; the counts are samples of its buffer (and of the view, at the same rate). */
function makeTrack(clip: {
  startSample?: number;
  offsetSamples?: number;
  durationSamples?: number;
}): ClipTrack {
  const { startSample = 0, offsetSamples = SAMPLE_RATE, durationSamples = SAMPLE_RATE } = clip;
  return {
    id: 't1',
    name: 't1',
    kind: 'audio',
    renderMode: 'spectrogram',
    clips: [
      {
        id: 'c1',
        start: startSample / SAMPLE_RATE,
        offset: offsetSamples / SAMPLE_RATE,
        duration: durationSamples / SAMPLE_RATE,
        audioBuffer,
      } as AudioClip,
    ],
    muted: false,
    soloed: false,
    volume: 1,
    pan: 0,
  } as ClipTrack;
}

function registration(extra: Partial<SpectrogramCanvasRegistration> = {}) {
  return {
    canvasId: 'c1-ch0-chunk0',
    canvas: {} as OffscreenCanvas,
    clipId: 'c1',
    channelIndex: 0,
    chunkIndex: 0,
    widthPx: 480,
    heightPx: 80,
    ...extra,
  };
}

async function mount(track: ClipTrack) {
  fake.timeline = { tracks: [track], isReady: true };
  const view = render(
    <SpectrogramProvider>
      <div />
    </SpectrogramProvider>
  );
  await act(async () => {});
  return view;
}

/** Registers a canvas, lets the render effect run and the worker calls settle. */
async function register(reg: SpectrogramCanvasRegistration) {
  await act(async () => {
    fake.integration!.registerSpectrogramCanvas(reg);
  });
  await act(async () => {});
}

function resetCalls() {
  fake.computeFFT = [];
  fake.renderChunks = [];
  fake.registerCanvas = [];
}

afterEach(() => {
  cleanup();
  resetCalls();
});

describe('SpectrogramProvider renders the range a canvas registered with (#812)', () => {
  it("a clip is rendered with the geometry its canvases registered with, not the committed track's", async () => {
    await mount(makeTrack({}));
    resetCalls();

    // The view draws the clip trimmed: 0.25 s further into the audio, 0.25 s shorter.
    await register(registration({ offsetSamples: 60_000, durationSamples: 36_000 }));

    expect(fake.computeFFT).toEqual([{ offsetSamples: 60_000, durationSamples: 36_000 }]);
    // What one registration costs: one canvas handed over, one FFT, one draw.
    expect(fake.registerCanvas).toEqual(['c1-ch0-chunk0']);
    expect(fake.renderChunks).toEqual([{ canvasIds: ['c1-ch0-chunk0'] }]);
  });

  // #913: a clip holds seconds; the range the worker gets is counted in the
  // samples of the clip's own buffer.
  it("a clip's range is counted at its buffer's rate, not the view's", async () => {
    const track = makeTrack({});
    const audioBuffer = {
      numberOfChannels: 1,
      sampleRate: 44100,
      getChannelData: () => new Float32Array(44100 * 4),
    } as unknown as AudioBuffer;
    const clip = { ...track.clips[0], audioBuffer, offset: 1, duration: 1.5 } as AudioClip;
    await mount({ ...track, clips: [clip] });
    resetCalls();

    await register(registration());

    expect(fake.computeFFT).toEqual([{ offsetSamples: 44100, durationSamples: 66150 }]);
  });

  it("a clip's place among the chunk tiers is counted at the view's rate, not its buffer's", async () => {
    const track = makeTrack({});
    const audioBuffer = {
      numberOfChannels: 1,
      sampleRate: 44100,
      getChannelData: () => new Float32Array(44100 * 4),
    } as unknown as AudioBuffer;
    // 10 s at the view's 48000 and 100 samples per pixel: the clip is at 4800 px,
    // so its one chunk (4800 to 5280) is in a viewport of 5000 to 5040. Counted at
    // the buffer's 44100 it would be at 4410 to 4890, outside viewport and buffer.
    const clip = { ...track.clips[0], audioBuffer, start: 10 } as AudioClip;
    fake.scrollContainers = [{ scrollLeft: 5000, clientWidth: 40 } as unknown as HTMLElement];
    try {
      await mount({ ...track, clips: [clip] });
      resetCalls();

      fake.integration!.registerSpectrogramCanvas(registration());
      // One turn of the render effect and its first phase: the viewport's chunks.
      await act(async () => {});

      expect(fake.renderChunks).toEqual([{ canvasIds: ['c1-ch0-chunk0'] }]);
    } finally {
      fake.scrollContainers = [];
    }
  });

  // On even bars a pixel is a stretch of beats, so the seconds in it follow the tempo.
  it('a clip drawn in stretches gives the worker the sample of each column', async () => {
    await mount(makeTrack({ durationSamples: 72_000 }));
    // Half a second over 100 px, then a second over 50.
    const segments = [
      { start: 0, end: 24_000, pixelStart: 0, pixelEnd: 100 },
      { start: 24_000, end: 72_000, pixelStart: 100, pixelEnd: 150 },
    ];
    const range = { offsetSamples: 48_000, durationSamples: 72_000 };
    await register(registration({ ...range, widthPx: 150, segments }));

    const [columns] = fake.columnSamples!;
    expect(columns).toHaveLength(150);
    expect([columns[0], columns[50], columns[125]]).toEqual([48_000, 60_000, 96_000]);

    // The same canvas with even time again: the stretches are gone.
    fake.integration!.unregisterSpectrogramCanvas('c1-ch0-chunk0');
    await register(registration({ ...range, widthPx: 150 }));
    expect(fake.columnSamples).toBeUndefined();
  });

  it('a clip of a song of one tempo is drawn at the zoom of that tempo, on even bars too', async () => {
    const tempos = [{ beat: 0, bpm: 60 }];
    fake.axis = beatsAxis.create({ tempos, sampleRate: SAMPLE_RATE, samplesPerPixel: 480 });
    try {
      fake.timeline = { tracks: [makeTrack({ durationSamples: 96_000 })], isReady: true };
      render(
        <MusicalTimeContext value={{ tempos, meters: [{ beat: 0, numerator: 4, denominator: 4 }] }}>
          <SpectrogramProvider>
            <div />
          </SpectrogramProvider>
        </MusicalTimeContext>
      );
      await act(async () => {});
      // Two seconds are two beats of 50 px.
      await register(registration({ widthPx: 100 }));
      expect(fake.drawnZoom).toBe(960);
      expect(fake.columnSamples).toBeUndefined();
    } finally {
      fake.axis = undefined;
    }
  });

  it('a registration without geometry is rendered from the committed track', async () => {
    await mount(makeTrack({}));
    resetCalls();

    await register(registration());

    expect(fake.computeFFT).toEqual([{ offsetSamples: SAMPLE_RATE, durationSamples: SAMPLE_RATE }]);
  });

  it('a canvas registered again without geometry is rendered from the committed track again', async () => {
    await mount(makeTrack({}));
    await register(registration({ offsetSamples: 60_000, durationSamples: 36_000 }));
    resetCalls();

    // The same canvas id with a new canvas and no range, while the first is
    // registered (an integration of its own; SpectrogramChannel releases the
    // id first): the old range is gone, and in development the provider warns.
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await register(registration());
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0][0])).toContain('registered by a second canvas');
    warn.mockRestore();

    expect(fake.computeFFT).toEqual([{ offsetSamples: SAMPLE_RATE, durationSamples: SAMPLE_RATE }]);
  });

  it('a committed track equal to the registered range redraws nothing (the release of a trim)', async () => {
    const view = await mount(makeTrack({}));
    await register(registration({ offsetSamples: 60_000, durationSamples: 36_000 }));
    resetCalls();

    // The trim is committed as it was drawn: the canvases do not register again.
    fake.timeline = {
      tracks: [makeTrack({ offsetSamples: 60_000, durationSamples: 36_000, startSample: 12_000 })],
      isReady: true,
    };
    view.rerender(
      <SpectrogramProvider>
        <div />
      </SpectrogramProvider>
    );
    await act(async () => {});

    expect(fake.computeFFT).toEqual([]);
    expect(fake.renderChunks).toEqual([]);
  });

  // Tracker #934: an undo (and a redo) of a trim. The tracks go back to the
  // old range, the view takes down the canvases drawn for the trimmed clip and
  // registers new ones for the old range (`SpectrogramChannel` keys them on it).
  describe('an undo and a redo of a trim', () => {
    const FULL = { offsetSamples: 0, durationSamples: 144_000 }; // 1440 px: two chunks
    const TRIMMED = { offsetSamples: 24_000, durationSamples: 48_000 }; // 480 px: one chunk
    const chunk = (chunkIndex: number, widthPx: number, range: typeof FULL) =>
      registration({ canvasId: `c1-ch0-chunk${chunkIndex}`, chunkIndex, widthPx, ...range });
    const fullChunks = [chunk(0, 1000, FULL), chunk(1, 440, FULL)];
    const trimmedChunks = [chunk(0, 480, TRIMMED)];

    /** The tracks change and, in the same commit, the view swaps the clip's canvases. */
    async function commit(
      view: Awaited<ReturnType<typeof mount>>,
      range: typeof FULL,
      gone: SpectrogramCanvasRegistration[],
      drawn: SpectrogramCanvasRegistration[]
    ) {
      fake.timeline = { tracks: [makeTrack(range)], isReady: true };
      await act(async () => {
        view.rerender(
          <SpectrogramProvider>
            <div />
          </SpectrogramProvider>
        );
        for (const reg of gone) fake.integration!.unregisterSpectrogramCanvas(reg.canvasId);
        for (const reg of drawn) fake.integration!.registerSpectrogramCanvas(reg);
      });
      await act(async () => {});
    }

    const drawnIds = () => fake.renderChunks.flatMap((call) => call.canvasIds).sort();

    it('an undo draws the clip for the range it had before the trim, on the new canvases', async () => {
      const view = await mount(makeTrack(FULL));
      for (const reg of fullChunks) await register(reg);
      await commit(view, TRIMMED, fullChunks, trimmedChunks); // the trim
      resetCalls();

      await commit(view, FULL, trimmedChunks, fullChunks); // its undo

      expect(fake.computeFFT.length).toBeGreaterThan(0);
      for (const call of fake.computeFFT) expect(call).toEqual(FULL);
      expect(drawnIds()).toEqual(['c1-ch0-chunk0', 'c1-ch0-chunk1']);
    });

    it('a redo draws the trimmed range again, and only the canvas the trimmed clip has', async () => {
      const view = await mount(makeTrack(FULL));
      for (const reg of fullChunks) await register(reg);
      await commit(view, TRIMMED, fullChunks, trimmedChunks); // the trim
      await commit(view, FULL, trimmedChunks, fullChunks); // its undo
      resetCalls();

      await commit(view, TRIMMED, fullChunks, trimmedChunks); // the redo

      expect(fake.computeFFT.length).toBeGreaterThan(0);
      for (const call of fake.computeFFT) expect(call).toEqual(TRIMMED);
      // The second chunk went with the undone range: it is not drawn again.
      expect(drawnIds()).toEqual(['c1-ch0-chunk0']);
    });
  });
});

describe('SpectrogramProvider calls onDrawn', () => {
  /** A stereo clip, and the draws the worker was asked for. */
  async function mountHeld() {
    const track = makeTrack({});
    const stereo = {
      numberOfChannels: 2,
      sampleRate: SAMPLE_RATE,
      getChannelData: () => new Float32Array(SAMPLE_RATE * 4),
    } as unknown as AudioBuffer;
    await mount({ ...track, clips: [{ ...track.clips[0], audioBuffer: stereo } as AudioClip] });
    resetCalls();
    const held: Array<() => void> = [];
    fake.holdDraw = () => new Promise((resolve) => held.push(resolve));
    return { finish: () => act(async () => held.shift()!()), held };
  }
  const channel = (channelIndex: number, extra: Partial<SpectrogramCanvasRegistration>) =>
    registration({ canvasId: `c1-ch${channelIndex}-chunk0`, channelIndex, ...extra });
  afterEach(() => {
    fake.holdDraw = null;
  });

  it('once, for both channels of a clip together, when both are drawn', async () => {
    const { finish } = await mountHeld();
    const drawn: string[] = [];
    await act(async () => {
      fake.integration!.registerSpectrogramCanvas(channel(0, { onDrawn: () => drawn.push('0') }));
      fake.integration!.registerSpectrogramCanvas(channel(1, { onDrawn: () => drawn.push('1') }));
    });
    // Channel by channel. One called alone would let its view register the next
    // part, which ends the pass before the other channel is drawn.
    await finish();
    expect(drawn).toEqual([]);
    await finish();
    expect(drawn).toEqual(['0', '1']);

    fake.holdDraw = null;
    await register(registration({ canvasId: 'c1-ch0-chunk1', chunkIndex: 1 }));
    expect(fake.renderChunks.length).toBeGreaterThan(2);
    expect(drawn).toEqual(['0', '1']);
  });

  it('not for a canvas released before its draw was done, nor for the next one of its id', async () => {
    const { finish } = await mountHeld();
    const [first, second] = [vi.fn(), vi.fn()];
    await register(channel(0, { onDrawn: first }));
    await act(async () => {
      fake.integration!.unregisterSpectrogramCanvas('c1-ch0-chunk0');
      fake.integration!.registerSpectrogramCanvas(channel(0, { onDrawn: second }));
    });
    await finish(); // the draw of the first
    expect(first).not.toHaveBeenCalled();
    expect(second).not.toHaveBeenCalled();
    await finish();
    expect(second).toHaveBeenCalledTimes(1);
  });

  it('not of the canvas before, for one registered under its id without a callback', async () => {
    const { finish } = await mountHeld();
    const first = vi.fn();
    await register(channel(0, { onDrawn: first }));
    await register(channel(0, {}));
    await finish();
    await finish();
    expect(first).not.toHaveBeenCalled();
  });

  it('a canvas replaced meanwhile is not drawn with the one before, also before React draws again', async () => {
    const { finish, held } = await mountHeld();
    const second = vi.fn();
    await act(async () => {
      fake.integration!.registerSpectrogramCanvas(channel(0, {}));
      fake.integration!.registerSpectrogramCanvas(channel(1, {}));
      const next = { canvasId: 'c1-ch1-chunk1', chunkIndex: 1 };
      fake.integration!.registerSpectrogramCanvas(channel(1, next));
    });
    expect(fake.renderChunks).toHaveLength(1); // of channel 0, held
    await act(async () => {
      fake.integration!.unregisterSpectrogramCanvas('c1-ch1-chunk0');
      fake.integration!.registerSpectrogramCanvas(channel(1, { onDrawn: second }));
      held.shift()!();
      for (let i = 0; i < 20; i++) await Promise.resolve();
      // The new canvas of channel 1 would be drawn from the part of the old one.
      expect(fake.renderChunks.slice(1)).toEqual([{ canvasIds: ['c1-ch1-chunk1'] }]);
    });
    expect(second).not.toHaveBeenCalled();
    await finish();
    await finish();
    expect(second).toHaveBeenCalledTimes(1);
  });

  it('one that throws leaves the others and the pass alone', async () => {
    const { finish } = await mountHeld();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const other = vi.fn();
    const fail = () => {
      throw new Error('the view');
    };
    await act(async () => {
      fake.integration!.registerSpectrogramCanvas(channel(0, { onDrawn: fail }));
      fake.integration!.registerSpectrogramCanvas(channel(1, { onDrawn: other }));
    });
    await finish();
    await finish();
    expect(other).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls.flat().join()).toContain('onDrawn');
    warn.mockRestore();
  });
});

// #1031: a trim leaves the audio where it is on the timeline, so what a canvas
// registered with also says where the view draws the clip.
describe('SpectrogramProvider draws the chunks on screen first (#1031)', () => {
  /** An element that shows `from` to `from + width` of the timeline. */
  const showing = (from: number, width = 900) =>
    ({ scrollLeft: from, clientWidth: width }) as unknown as HTMLElement;
  /** Three chunks of a clip 3000 px wide. */
  const chunks = (extra: Partial<SpectrogramCanvasRegistration> = {}, view = '') =>
    [0, 1, 2].map((chunkIndex) =>
      registration({
        canvasId: `c1-ch0-chunk${chunkIndex}${view}`,
        chunkIndex,
        widthPx: 1000,
        ...extra,
      })
    );
  /** The canvases of each draw, in the order the worker was asked for them. */
  async function drawnOrder(track: ClipTrack, registrations: SpectrogramCanvasRegistration[]) {
    await mount(track);
    resetCalls();
    await act(async () => {
      for (const reg of registrations) fake.integration!.registerSpectrogramCanvas(reg);
    });
    const ids = () => fake.renderChunks.flatMap(({ canvasIds }) => canvasIds);
    await vi.waitFor(() => expect(ids()).toHaveLength(registrations.length));
    return fake.renderChunks.map(({ canvasIds }) => canvasIds);
  }
  const withBuffer = (track: ClipTrack, sampleRate: number): ClipTrack => {
    const buffer = { ...audioBuffer, sampleRate } as unknown as AudioBuffer;
    return { ...track, clips: [{ ...track.clips[0], audioBuffer: buffer } as AudioClip] };
  };
  afterEach(() => {
    fake.scrollContainers = [];
    fake.axis = undefined;
  });

  it.each([
    // The left edge is at 5000 px in the tracks.
    ['to the left', 0, 0],
    ['to the right', 700_000, 7000],
  ])('of a clip whose left edge is dragged %s', async (_, offsetSamples, left) => {
    fake.scrollContainers = [showing(left + 50)];
    const track = makeTrack({ startSample: 500_000, offsetSamples: 500_000 });
    const order = await drawnOrder(track, chunks({ offsetSamples, durationSamples: 300_000 }));
    expect(order[0]).toEqual(['c1-ch0-chunk0']);
  });

  // The case of #1432: only the length is another one.
  it('of a clip whose right edge is dragged, from the place the tracks have', async () => {
    fake.scrollContainers = [showing(5050)];
    const track = makeTrack({ startSample: 500_000, offsetSamples: 500_000 });
    const range = { offsetSamples: 500_000, durationSamples: 300_000 };
    expect((await drawnOrder(track, chunks(range)))[0]).toEqual(['c1-ch0-chunk0']);
  });

  it('from the place the tracks have, for canvases registered without a range', async () => {
    fake.scrollContainers = [showing(2050)];
    const order = await drawnOrder(makeTrack({ durationSamples: 300_000 }), chunks());
    expect(order[0]).toEqual(['c1-ch0-chunk2']);
  });

  it('with audio at another rate than the view', async () => {
    fake.scrollContainers = [showing(2050)];
    const track = withBuffer(makeTrack({ startSample: 0, offsetSamples: 0 }), 24_000);
    // 200,000 samples of the view, 2000 px, are 100,000 of the buffer.
    const range = { offsetSamples: 100_000, durationSamples: 150_000 };
    const order = await drawnOrder(track, chunks(range));
    expect(order[0]).toEqual(['c1-ch0-chunk0']);
  });

  it('on even bars, where the tempo says how wide a second is', async () => {
    // 1000 px a second for the first second, then 500.
    const tempos = [
      { beat: 0, bpm: 120 },
      { beat: 2, bpm: 60 },
    ];
    fake.axis = beatsAxis.create({ tempos, sampleRate: SAMPLE_RATE, samplesPerPixel: 48 });
    // The clip is at 0 in the tracks and drawn from 3 s: at 2000 px, not at 3000.
    fake.scrollContainers = [showing(2050)];
    const range = { offsetSamples: 3 * SAMPLE_RATE, durationSamples: 6 * SAMPLE_RATE };
    const order = await drawnOrder(makeTrack({ offsetSamples: 0 }), chunks(range));
    expect(order[0]).toEqual(['c1-ch0-chunk0']);
  });

  it('in each view for the part that view draws', async () => {
    // One view has the clip trimmed to 2000 px, the other draws it at 0 as the tracks have it.
    const view = (viewNumber: number, offsetSamples: number) =>
      chunks(
        {
          viewNumber,
          offsetSamples,
          durationSamples: 300_000,
          getScrollContainer: () => showing(2050),
        },
        `@${viewNumber}`
      );
    const order = await drawnOrder(makeTrack({ offsetSamples: 0, durationSamples: 300_000 }), [
      ...view(1, 200_000),
      ...view(2, 0),
    ]);
    const firstOf = (viewNumber: number) =>
      order.find(([id]) => id.endsWith(`@${viewNumber}`)) ?? [];
    expect(firstOf(1)).toEqual(['c1-ch0-chunk0@1']);
    expect(firstOf(2)).toEqual(['c1-ch0-chunk2@2']);
  });
});
