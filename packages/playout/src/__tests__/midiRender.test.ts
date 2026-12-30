import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { ClipTrack, MidiClip } from '@waveform-playlist/core';
import type { SoundFontCache } from '../SoundFontCache';

interface Built {
  kind: 'synth' | 'soundFont';
  options: Record<string, unknown>;
  /** Tone's global context when the voices were made. */
  context: unknown;
}

const state = vi.hoisted(() => ({
  current: undefined as unknown,
  built: [] as Array<{ kind: string; options: Record<string, unknown>; context: unknown }>,
  disposed: 0,
  contexts: [] as Array<{ args: number[]; started: number[][]; rendered: number[] }>,
  buildError: undefined as Error | undefined,
  renderError: undefined as Error | undefined,
}));

vi.mock('../songTempo', async () => (await import('./helpers/fakeSong')).fakeSongTempo);
vi.mock('tone', () => ({
  getContext: () => state.current,
  setContext: (context: unknown) => {
    state.current = context;
  },
  // The length of a synth's release.
  Synth: { getDefaults: () => ({ envelope: { release: 1 } }) },
  PolySynth: { getDefaults: () => ({ maxPolyphony: 2 }) },
  Gain: class {
    connected: unknown;
    connect(destination: unknown) {
      this.connected = destination;
      return this;
    }
  },
}));

const fakeTrack = vi.hoisted(
  () => (kind: string) =>
    class {
      constructor(options: Record<string, unknown>) {
        if (state.buildError) throw state.buildError;
        state.built.push({ kind, options, context: state.current });
      }
      dispose() {
        state.disposed += 1;
      }
    }
);
vi.mock('../MidiToneTrack', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../MidiToneTrack')>()),
  MidiToneTrack: fakeTrack('synth'),
}));
vi.mock('../SoundFontToneTrack', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../SoundFontToneTrack')>()),
  SoundFontToneTrack: fakeTrack('soundFont'),
}));

class FakeAudioBuffer {
  readonly length: number;
  readonly numberOfChannels: number;
  readonly sampleRate: number;
  private readonly channels: Float32Array[];
  constructor(options: { length: number; numberOfChannels: number; sampleRate: number }) {
    this.length = options.length;
    this.numberOfChannels = options.numberOfChannels;
    this.sampleRate = options.sampleRate;
    this.channels = Array.from(
      { length: options.numberOfChannels },
      () => new Float32Array(options.length)
    );
  }
  getChannelData(channel: number) {
    return this.channels[channel];
  }
  copyToChannel(source: Float32Array, channel: number, start = 0) {
    this.channels[channel].set(source, start);
  }
}

vi.mock('../exportOfflineContext', () => ({
  TICK_FRAMES: 128,
  EARLY_SAMPLES: 1 / 1024,
  createExportOfflineContext: (channels: number, frames: number, sampleRate: number) => {
    const record = { args: [channels, frames, sampleRate], started: [], rendered: [] } as {
      args: number[];
      started: number[][];
      rendered: number[];
    };
    state.contexts.push(record);
    return {
      destination: 'offline destination',
      sampleRate,
      transport: {
        toTicks: (seconds: number) => seconds * TICKS_PER_SECOND,
        start: (time: number, offset: number) => record.started.push([time, offset]),
      },
      renderAudio: async (seconds: number) => {
        record.rendered.push(seconds);
        if (state.renderError) throw state.renderError;
        const buffer = new FakeAudioBuffer({
          length: frames,
          numberOfChannels: channels,
          sampleRate,
        });
        // Each sample holds its frame + 1; the right channel its negative.
        for (let i = 0; i < frames; i++) {
          buffer.getChannelData(0)[i] = i + 1;
          if (channels > 1) buffer.getChannelData(1)[i] = -(i + 1);
        }
        return buffer;
      },
    };
  },
}));

import { song } from './helpers/fakeSong';
import { inBeats, STEADY } from './helpers/notes';
import { prepareMidiRender } from '../midiRender';

const RATE = 1000;
/** 192 ticks a beat at 120 beats a minute, as in Tone's offline context. */
const TICKS_PER_SECOND = 384;
const SECONDS = { midi: 60, name: 'C4', time: 0, duration: 0.5, velocity: 0.9, channel: 0 };
const NOTE = inBeats(SECONDS);
const live = { id: 'live' };

const midiTrack = (clipFields: Partial<MidiClip> = {}) =>
  ({
    id: 'M',
    name: 'M',
    kind: 'midi',
    muted: true,
    soloed: false,
    volume: 0.3,
    pan: -1,
    clips: [
      {
        id: 'c',
        start: 2,
        duration: 1,
        offset: 0,
        sourceDuration: 1,
        midiNotes: [NOTE],
        ...clipFields,
      },
    ],
  }) satisfies ClipTrack;

const soundFont = (isLoaded = true) =>
  ({
    isLoaded,
    getAudioBuffer: () => ({
      buffer: { duration: 9, numberOfChannels: 1 },
      playbackRate: 1,
      loopMode: 1,
      releaseVolEnv: 0.2,
    }),
  }) as unknown as SoundFontCache & { isLoaded: boolean };

const window = { startTime: 0, duration: 4, sampleRate: RATE };

beforeEach(() => {
  state.current = live;
  state.built.length = 0;
  state.contexts.length = 0;
  state.disposed = 0;
  state.buildError = undefined;
  state.renderError = undefined;
  vi.stubGlobal('AudioBuffer', FakeAudioBuffer);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('prepareMidiRender (#759)', () => {
  it('a track without notes has nothing to render', () => {
    expect(prepareMidiRender(midiTrack({ midiNotes: [] }), STEADY, undefined)).toBeNull();
  });

  it('ends when the last note has faded out', () => {
    // From 2 s, 0.5 s long, and the synth's release of 1 s.
    expect(prepareMidiRender(midiTrack(), STEADY, undefined)?.endTime).toBeCloseTo(3.5, 9);
  });

  it('builds the voices on the offline context, at unity, before any mix', async () => {
    const buffer = await prepareMidiRender(midiTrack(), STEADY, undefined)!.render(window);
    expect(buffer.length).toBe(4000);
    expect(state.contexts).toHaveLength(1);
    expect(state.built).toHaveLength(1);
    const [voices] = state.built as Built[];
    expect(voices.kind).toBe('synth');
    expect(voices.context).not.toBe(live);
    expect(voices.options.track).toMatchObject({
      gain: 1,
      stereoPan: 0,
      muted: false,
      startTime: 2,
    });
    expect(voices.options.preFaderDestination).toBe(true);
    expect(voices.options.destination).toMatchObject({ connected: 'offline destination' });
    expect(state.disposed).toBe(1);
  });

  it('gives the live context back before it renders, and when the build fails', async () => {
    const prepared = prepareMidiRender(midiTrack(), STEADY, undefined)!;
    const rendering = prepared.render(window);
    expect(state.current).toBe(live);
    await rendering;
    state.buildError = new Error('no voice');
    await expect(prepared.render(window)).rejects.toThrow('no voice');
    expect(state.current).toBe(live);
  });

  it('disposes the voices when the render fails', async () => {
    state.renderError = new Error('no render');
    await expect(prepareMidiRender(midiTrack(), STEADY, undefined)!.render(window)).rejects.toThrow(
      'no render'
    );
    expect(state.disposed).toBe(1);
  });

  describe('renders from the first note that sounds in the window', () => {
    /** 128 frames at 1000 Hz. */
    const BLOCK = 0.128;
    /** Twice as early as the clock (`EARLY_SAMPLES`). */
    const EARLY = 2 / 1024 / RATE;
    const note = (time: number, fields = {}) => inBeats({ ...SECONDS, time, ...fields });
    const notesAt = (...midiNotes: (typeof NOTE)[]) =>
      midiTrack({ start: 0, duration: 100, midiNotes });
    const renderOf = async (track: ClipTrack, startTime: number, duration: number) => {
      const buffer = await prepareMidiRender(track, STEADY, undefined)!.render({
        startTime,
        duration,
        sampleRate: RATE,
      });
      return { buffer, context: state.contexts[0] };
    };

    it('whole blocks and whole ticks from 0, so the samples are those of a render from 0', async () => {
      // Heard from 2 s: 15 blocks are 1.92 s, 16 are past it.
      const { buffer, context } = await renderOf(midiTrack(), 0, 4);
      const from = 15 * BLOCK;
      expect(context.args).toEqual([1, 4000 - 1920, RATE]);
      expect(context.rendered).toEqual([2.08]);
      const [[time, offset]] = context.started;
      const tick = offset * TICKS_PER_SECOND;
      expect(tick).toBeCloseTo(Math.round(tick), 9);
      // Earlier than the clock, whose tick at a block's edge then has the note on that edge.
      expect(offset - time).toBeCloseTo(from + EARLY, 12);
      expect(time).toBeGreaterThanOrEqual(0);
      // The notes get their times from the song, which is that much early too.
      expect(song.follow).toHaveBeenLastCalledWith(-EARLY, from);
      expect(time).toBeLessThan(1 / TICKS_PER_SECOND);
      // Placed where it sounds; silent before.
      const samples = buffer.getChannelData(0);
      expect([buffer.length, samples[1919], samples[1920], samples[3999]]).toEqual([
        4000, 0, 1, 2080,
      ]);
    });

    it('a note less than 10 ms after a block has the block before it too', async () => {
      const { context } = await renderOf(notesAt(note(16 * BLOCK + 0.009)), 0, 3);
      expect(context.args[1]).toBe(3000 - 1920);
    });

    it('starts the Transport on a later tick than the one the context starts on', async () => {
      // 125 blocks at 48 kHz are tick 128: a hair before it lies in the past.
      const track = notesAt(note(0.344));
      const window48 = { startTime: 0, duration: 1, sampleRate: 48000 };
      await prepareMidiRender(track, STEADY, undefined)!.render(window48);
      const [[time, offset]] = state.contexts[0].started;
      expect(state.contexts[0].args[1]).toBe(48000 - 125 * 128);
      expect(Math.round(offset * TICKS_PER_SECOND)).toBe(129);
      expect(time).toBeGreaterThan(0);
    });

    it('a note at the start of the timeline has a block before it', async () => {
      const { buffer, context } = await renderOf(notesAt(note(0)), 0, 2);
      expect(context.args).toEqual([1, 2128, RATE]);
      const [[start, offset]] = context.started;
      expect(offset).toBe(0);
      expect(start).toBeCloseTo(BLOCK - EARLY, 12);
      // The block is cut off.
      const samples = buffer.getChannelData(0);
      expect([buffer.length, samples[0], samples[1999]]).toEqual([2000, 129, 2128]);
    });

    it('goes back to a note that began before the window, and cuts off what lies before it', async () => {
      // The first has faded out at 21.5 s, the second at 32.5 s.
      const { buffer, context } = await renderOf(notesAt(note(20), note(31)), 32, 0.25);
      // 242 blocks: 30.976 s.
      expect(context.args).toEqual([1, 32250 - 30976, RATE]);
      const samples = buffer.getChannelData(0);
      expect([buffer.length, samples[0], samples[249]]).toEqual([250, 1025, 1274]);
    });

    it('cuts at the nearest sample', async () => {
      const { buffer } = await renderOf(notesAt(note(0.05)), 1.2346, 0.25);
      expect(buffer.getChannelData(0)[0]).toBe(1236);
    });

    it('is silent, and builds nothing, where no note sounds', async () => {
      for (const [startTime, duration] of [
        [21.5, 5],
        [5, 15],
        [21.6, 0.0001],
      ]) {
        const { buffer } = await renderOf(notesAt(note(20), note(31)), startTime, duration);
        expect(buffer.length).toBe(Math.max(1, duration * RATE));
        expect(buffer.numberOfChannels).toBe(1);
        expect(buffer.getChannelData(0).some((sample) => sample !== 0)).toBe(false);
      }
      expect(state.built).toHaveLength(0);
      expect(state.contexts).toHaveLength(0);
    });

    it('starts with the timeline when more notes sound at once than the synths have voices for', async () => {
      // Three at once somewhere, of which the third has no voice.
      const chord = [note(4), note(4.1), note(4.2)];
      const { context } = await renderOf(notesAt(...chord, note(31)), 32, 0.25);
      expect(context.args[1]).toBe(32250 + 128);
      expect(context.started[0][1]).toBe(0);

      // A voice is free when its note has faded out.
      state.contexts.length = 0;
      const spread = [note(4), note(4.1), note(6)];
      expect((await renderOf(notesAt(...spread, note(31)), 32, 0.25)).context.args[1]).toBe(1274);

      // Not yet a moment after that: Tone frees it a little later (the first ends at 5.5 s).
      state.contexts.length = 0;
      const close = [note(4), note(4.1), note(5.55)];
      const tooSoon = await renderOf(notesAt(...close, note(31)), 32, 0.25);
      expect(tooSoon.context.args[1]).toBe(32250 + 128);

      // A SoundFont plays any number.
      state.contexts.length = 0;
      const sampled = prepareMidiRender(notesAt(...chord, note(31)), STEADY, soundFont())!;
      await sampled.render({ startTime: 31.5, duration: 0.25, sampleRate: RATE });
      expect(state.contexts[0].args[1]).toBe(31750 - 30976);
    });

    it('is stereo when a stereo voice sounds in the window', async () => {
      const snare = note(20, { midi: 38, channel: 9 });
      const track = notesAt(snare, note(31));
      const first = await renderOf(track, 19, 2);
      expect(first.context.args[0]).toBe(2);
      expect(first.buffer.numberOfChannels).toBe(2);
      const at = first.buffer.getChannelData(1).findIndex((sample) => sample !== 0);
      expect(first.buffer.getChannelData(1)[at]).toBe(-1);
      state.contexts.length = 0;
      expect((await renderOf(track, 31, 1)).context.args[0]).toBe(1);
    });
  });

  it('plays the SoundFont that was loaded when it was prepared', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const cache = soundFont(false);
    const synths = prepareMidiRender(midiTrack(), STEADY, cache)!;
    cache.isLoaded = true;
    const sampled = prepareMidiRender(midiTrack({ midiProgram: 42 }), STEADY, cache)!;
    await synths.render(window);
    await sampled.render(window);
    expect((state.built as Built[]).map(({ kind }) => kind)).toEqual(['synth', 'soundFont']);
    expect(state.built[1].options).toMatchObject({ soundFontCache: cache, programNumber: 42 });
  });
});
