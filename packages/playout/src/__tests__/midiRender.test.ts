import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { AudioClip, ClipTrack } from '@waveform-playlist/core';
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
  contexts: [] as Array<{ args: number[]; started: number[]; rendered: number[] }>,
  buildError: undefined as Error | undefined,
  renderError: undefined as Error | undefined,
}));

vi.mock('tone', () => ({
  getContext: () => state.current,
  setContext: (context: unknown) => {
    state.current = context;
  },
  // The length of a synth's release.
  Synth: { getDefaults: () => ({ envelope: { release: 1 } }) },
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
  copyToChannel(source: Float32Array, channel: number) {
    this.channels[channel].set(source);
  }
}

vi.mock('../exportOfflineContext', () => ({
  createExportOfflineContext: (channels: number, frames: number, sampleRate: number) => {
    const record = { args: [channels, frames, sampleRate], started: [], rendered: [] } as {
      args: number[];
      started: number[];
      rendered: number[];
    };
    state.contexts.push(record);
    return {
      destination: 'offline destination',
      transport: { start: (time: number) => record.started.push(time) },
      renderAudio: async (seconds: number) => {
        record.rendered.push(seconds);
        if (state.renderError) throw state.renderError;
        const buffer = new FakeAudioBuffer({
          length: frames,
          numberOfChannels: channels,
          sampleRate,
        });
        // Each sample holds its frame; the right channel its negative.
        for (let i = 0; i < frames; i++) {
          buffer.getChannelData(0)[i] = i;
          buffer.getChannelData(1)[i] = -i;
        }
        return buffer;
      },
    };
  },
}));

import { prepareMidiRender } from '../midiRender';

const RATE = 1000;
const NOTE = { midi: 60, name: 'C4', time: 0, duration: 0.5, velocity: 0.9, channel: 0 };
const live = { id: 'live' };

const midiTrack = (clipFields: Partial<AudioClip> = {}) =>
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
        gain: 1,
        midiNotes: [NOTE],
        ...clipFields,
      },
    ],
  }) satisfies ClipTrack;

const soundFont = (isLoaded = true) =>
  ({ isLoaded, getAudioBuffer: () => null }) as unknown as SoundFontCache & { isLoaded: boolean };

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
    expect(prepareMidiRender(midiTrack({ midiNotes: [] }), undefined)).toBeNull();
  });

  it('ends when the last note has faded out', () => {
    // From 2 s, 0.5 s long, and the synth's release of 1 s.
    expect(prepareMidiRender(midiTrack(), undefined)?.endTime).toBeCloseTo(3.5, 9);
  });

  it('builds the voices on the offline context, at unity, before any mix', async () => {
    const buffer = await prepareMidiRender(midiTrack(), undefined)!.render(window);
    expect(buffer.length).toBe(4000);
    expect(state.contexts).toEqual([{ args: [2, 4000, RATE], started: [0], rendered: [4] }]);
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
    const prepared = prepareMidiRender(midiTrack(), undefined)!;
    const rendering = prepared.render(window);
    expect(state.current).toBe(live);
    await rendering;
    state.buildError = new Error('no voice');
    await expect(prepared.render(window)).rejects.toThrow('no voice');
    expect(state.current).toBe(live);
  });

  it('disposes the voices when the render fails', async () => {
    state.renderError = new Error('no render');
    await expect(prepareMidiRender(midiTrack(), undefined)!.render(window)).rejects.toThrow(
      'no render'
    );
    expect(state.disposed).toBe(1);
  });

  it('a window later on is cut from a render that starts with the timeline', async () => {
    const buffer = await prepareMidiRender(midiTrack(), undefined)!.render({
      startTime: 1.5,
      duration: 0.25,
      sampleRate: RATE,
    });
    expect(state.contexts[0].args).toEqual([2, 1750, RATE]);
    expect(buffer.length).toBe(250);
    expect(buffer.sampleRate).toBe(RATE);
    expect([buffer.getChannelData(0)[0], buffer.getChannelData(1)[249]]).toEqual([1500, -1749]);
  });

  it('plays the SoundFont that was loaded when it was prepared', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const cache = soundFont(false);
    const synths = prepareMidiRender(midiTrack(), cache)!;
    cache.isLoaded = true;
    const sampled = prepareMidiRender(midiTrack({ midiProgram: 42 }), cache)!;
    await synths.render(window);
    await sampled.render(window);
    expect((state.built as Built[]).map(({ kind }) => kind)).toEqual(['synth', 'soundFont']);
    expect(state.built[1].options).toMatchObject({ soundFontCache: cache, programNumber: 42 });
  });
});
