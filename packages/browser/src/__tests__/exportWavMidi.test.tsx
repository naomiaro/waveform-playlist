// @vitest-environment jsdom
//
// The WAV export of MIDI tracks (#759): the playout adapter of the provider
// renders their notes (`prepareMidiRender`), one track after the other. Each
// goes through its effects, volume and pan into one mix (engine's
// `ExportMidi.mix`), which the export plays into the master volume.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const tone = vi.hoisted(() => {
  class MockNode {
    connections: unknown[] = [];
    input = { gain: { setValueAtTime() {} } };
    connect(dest: unknown) {
      this.connections.push(dest);
      return this;
    }
  }
  const volumes: MockNode[] = [];
  const gains: MockNode[] = [];
  class Volume extends MockNode {
    constructor(..._args: unknown[]) {
      super();
      volumes.push(this);
    }
  }
  class Gain extends MockNode {
    constructor(..._args: unknown[]) {
      super();
      gains.push(this);
    }
  }
  const players: Player[] = [];
  class Player extends MockNode {
    starts: unknown[][] = [];
    constructor(readonly buffer: ToneAudioBuffer) {
      super();
      players.push(this);
    }
    start(...args: unknown[]) {
      this.starts.push(args);
    }
  }
  class ToneAudioBuffer {
    constructor(readonly buffer: unknown) {}
  }
  return { MockNode, Volume, Gain, Player, ToneAudioBuffer, volumes, gains, players };
});

/** The renders of MIDI, by track, and the builds of the offline graph. */
const order = vi.hoisted(() => [] as string[]);

const renderMock = vi.hoisted(() => ({
  destinations: [] as object[],
  durations: [] as number[],
  /** How many tracks of notes, and mixes of them, each build plays. */
  played: [] as number[],
}));

const FakeAudioBuffer = vi.hoisted(
  () =>
    class {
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
);

// Run core's real pan matrix against a minimal native node graph.
const native = vi.hoisted(() => {
  class Node {
    gain = { value: 1 };
    connections: Node[] = [];
    connect(destination: Node) {
      this.connections.push(destination);
    }
  }
  const splitters: Node[] = [];
  const mergers: Node[] = [];
  return {
    splitters,
    mergers,
    context: {
      createGain: () => new Node(),
      createChannelSplitter: () => {
        const node = new Node();
        splitters.push(node);
        return node;
      },
      createChannelMerger: () => {
        const node = new Node();
        mergers.push(node);
        return node;
      },
    },
  };
});

vi.mock('tone', () => ({
  Volume: tone.Volume,
  Gain: tone.Gain,
  Player: tone.Player,
  ToneAudioBuffer: tone.ToneAudioBuffer,
  connect: (
    source: (typeof native.mergers)[number],
    destination: (typeof native.mergers)[number]
  ) => source.connect(destination),
}));

vi.mock('@waveform-playlist/playout', () => ({
  getGlobalAudioContext: () => ({ sampleRate: 48000 }),
}));

vi.mock('../utils/renderToneOffline', () => ({
  renderToneOffline: async (build: (context: unknown) => Promise<void>, duration: number) => {
    renderMock.durations.push(duration);
    order.push('build');
    const destination = {};
    renderMock.destinations.push(destination);
    await build({ destination, rawContext: native.context, transport: { start: () => {} } });
    renderMock.played.push(tone.players.length - renderMock.played.reduce((a, b) => a + b, 0));
    // Silent, so an effect's tail ends with the content.
    return new FakeAudioBuffer({
      length: Math.round(duration * 48000),
      numberOfChannels: 1,
      sampleRate: 48000,
    });
  },
}));
vi.mock('../utils/wavEncoder', () => ({
  encodeWav: () => new Blob(),
  downloadBlob: () => {},
}));
import { renderHook, act } from '@testing-library/react';
import type { AudioClip, ClipTrack, MidiClip } from '@waveform-playlist/core';
import type { MidiRenderWindow, PlayoutAdapter } from '@waveform-playlist/engine';
import type { ReactNode } from 'react';
import {
  BLOCKED,
  PlayoutAdapterContext,
  type PlayoutAdapterSource,
} from '../contexts/providerContexts';
import { useExportWav, type ExportOptions } from '../hooks/useExportWav';
import { recordingAdapter, TestProvider } from './helpers/arrangementProvider';
import { TEMPO } from './helpers/tempo';

const RATE = 48000;

/** `useExportWav()` under a provider with this adapter. */
function exportUnder(value: PlayoutAdapterSource | typeof BLOCKED) {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <PlayoutAdapterContext value={value}>{children}</PlayoutAdapterContext>
  );
  return renderHook(() => useExportWav(), { wrapper });
}

const sourceOf = (adapter: Partial<PlayoutAdapter> | null): PlayoutAdapterSource => ({
  next: async () => adapter as PlayoutAdapter | null,
  onLeaves: () => () => {},
  tempo: () => TEMPO,
});

/**
 * An adapter that renders MIDI: the notes of each track end where `ends` says,
 * else at 1 s, and are the constant 1 on the left and 0.5 on the right.
 */
function midiAdapter(ends: Record<string, number> = {}) {
  const windows: Array<{ id: string } & MidiRenderWindow> = [];
  const buffers = new Map<string, object>();
  const prepareMidiRender: NonNullable<PlayoutAdapter['prepareMidiRender']> = vi.fn(({ id }) => ({
    endTime: ends[id] ?? 1,
    render: async (window: MidiRenderWindow) => {
      order.push(id);
      windows.push({ id, ...window });
      const buffer = new FakeAudioBuffer({
        length: Math.round(window.duration * window.sampleRate),
        numberOfChannels: 2,
        sampleRate: window.sampleRate,
      });
      buffer.getChannelData(0).fill(1);
      buffer.getChannelData(1).fill(0.5);
      buffers.set(id, buffer);
      return buffer as unknown as AudioBuffer;
    },
  }));
  return { prepareMidiRender, windows, buffers };
}

async function run(
  { result }: ReturnType<typeof exportUnder>,
  tracks: ClipTrack[],
  options: ExportOptions = {}
) {
  await act(async () => {
    await result.current.exportWav(tracks, [], { autoDownload: false, ...options });
  });
}

const NOTE = { midi: 60, name: 'C4', startBeat: 0, durationBeats: 1, velocity: 0.9, channel: 0 };

const times = (id: string) => ({
  id: id + '-clip',
  start: 0,
  duration: 1,
  offset: 0,
  sourceDuration: 1,
});
const mix = { muted: false, soloed: false, volume: 1, pan: 0 };

function midiTrack(id: string, clipFields: Partial<MidiClip> = {}) {
  const clip = { ...times(id), midiNotes: [NOTE], ...clipFields } satisfies MidiClip;
  return { id, name: id, kind: 'midi', clips: [clip], ...mix } satisfies ClipTrack;
}

function audioTrack(id: string, clipFields: Partial<AudioClip> = {}) {
  const clip = { ...times(id), gain: 1, ...clipFields } satisfies AudioClip;
  return { id, name: id, kind: 'audio', clips: [clip], ...mix } satisfies ClipTrack;
}

/** Both sides of the start of a buffer that is played. */
const levels = (player: (typeof tone.players)[number]) => {
  const buffer = player.buffer.buffer as InstanceType<typeof FakeAudioBuffer>;
  return [0, 1].map((channel) => buffer.getChannelData(channel)[0]);
};
const near = (...values: number[]) => values.map((value) => expect.closeTo(value, 6));

beforeEach(() => vi.stubGlobal('AudioBuffer', FakeAudioBuffer));

afterEach(() => {
  vi.unstubAllGlobals();
  renderMock.played.length = 0;
  order.length = 0;
  tone.volumes.length = 0;
  tone.gains.length = 0;
  tone.players.length = 0;
  renderMock.destinations.length = 0;
  renderMock.durations.length = 0;
  native.splitters.length = 0;
  native.mergers.length = 0;
  vi.restoreAllMocks();
});

describe('exportWav renders MIDI tracks (#759)', () => {
  it('plays what the adapter renders, rendered before the graph is built', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const adapter = midiAdapter({ M: 2.5 });
    await run(exportUnder(sourceOf(adapter)), [midiTrack('M')]);

    expect(adapter.prepareMidiRender).toHaveBeenCalledTimes(1);
    expect(adapter.windows).toEqual([{ id: 'M', startTime: 0, duration: 2.5, sampleRate: RATE }]);
    expect(order).toEqual(['M', 'build']);
    expect(tone.players).toHaveLength(1);
    expect(tone.players[0].starts).toEqual([[0]]);
    // Into the master volume, the first Volume.
    expect(tone.players[0].connections).toEqual([tone.volumes[0]]);
    expect(warn).not.toHaveBeenCalled();
  });

  it('plays one mix of all MIDI tracks, each with its volume and the mono pan law', async () => {
    const quiet = { ...midiTrack('M'), volume: 0.5, pan: -1, panLaw: 'stereo' as const };
    const loud = { ...midiTrack('N'), volume: 3 };
    await run(exportUnder(sourceOf(midiAdapter())), [quiet, loud, midiTrack('O')]);
    expect(order).toEqual(['M', 'N', 'O', 'build']);
    expect(tone.players).toHaveLength(1);
    expect(levels(tone.players[0])).toEqual(near(0.5 + 4 * Math.SQRT1_2, 0.5 * 4 * Math.SQRT1_2));
  });

  it('has the sound of one MIDI track in memory at a time', async () => {
    const adapter = midiAdapter();
    const effects = vi.fn();
    const tracks = [midiTrack('M'), midiTrack('N'), midiTrack('O')];
    await run(exportUnder(sourceOf(adapter)), tracks, {
      duration: 1,
      createOfflineTrackEffects: (id) => (id === 'O' ? undefined : effects),
    });
    // A build for the effects of M, one for those of N, and the mix.
    expect(order).toEqual(['M', 'build', 'N', 'build', 'O', 'build']);
    expect(renderMock.played).toEqual([1, 1, 1]);
    expect(tone.players[0].buffer.buffer).toBe(adapter.buffers.get('M'));
    expect(tone.players[1].buffer.buffer).toBe(adapter.buffers.get('N'));
  });

  it('goes through the effects of the track, and disposes them, before the next', async () => {
    const dispose = vi.fn(() => void order.push('dispose'));
    const effects = vi.fn((..._args: unknown[]) => dispose);
    await run(exportUnder(sourceOf(midiAdapter())), [midiTrack('M'), midiTrack('N')], {
      duration: 1,
      createOfflineTrackEffects: () => effects,
    });
    expect(effects).toHaveBeenCalledTimes(2);
    const [input, fader, isOffline] = effects.mock.calls[0];
    expect(isOffline).toBe(true);
    expect(tone.players[0].connections).toEqual([input]);
    expect((fader as (typeof tone.volumes)[number]).connections).toEqual([
      renderMock.destinations[0],
    ]);
    expect(order).toEqual(['M', 'build', 'dispose', 'N', 'build', 'dispose', 'build']);
  });

  it('an effect that fails ends the export before the next track', async () => {
    const adapter = midiAdapter();
    const { result } = exportUnder(sourceOf(adapter));
    await act(async () => {
      const file = result.current.exportWav([midiTrack('M'), midiTrack('N')], [], {
        autoDownload: false,
        createOfflineTrackEffects: () => () => {
          throw new Error('no effect');
        },
      });
      await expect(file).rejects.toThrow('no effect');
    });
    expect(order).toEqual(['M', 'build']);
    expect(result.current.isExporting).toBe(false);
  });

  it('renders only the tracks that are heard, and counts every one for the length', async () => {
    const adapter = midiAdapter({ long: 7 });
    const muted = { ...midiTrack('long'), muted: true };
    const hook = exportUnder(sourceOf(adapter));
    for (const trackId of [undefined, 'M']) {
      await run(hook, [midiTrack('M'), muted], { trackId });
    }
    expect(renderMock.durations).toEqual([7, 7]);
    expect(adapter.windows.map(({ id }) => id)).toEqual(['M', 'M']);
  });

  it('keeps the length of the timeline when no note rings past it, and a given one', async () => {
    const hook = exportUnder(sourceOf(midiAdapter({ M: 2 })));
    await run(hook, [midiTrack('M', { duration: 5 })]);
    await run(hook, [midiTrack('M')], { duration: 0.5 });
    expect(renderMock.durations).toEqual([5, 0.5]);
  });

  it('asks for no more than the notes of a track, however long the file is', async () => {
    const adapter = midiAdapter({ M: 1.5, long: 600 });
    await run(exportUnder(sourceOf(adapter)), [midiTrack('M'), midiTrack('long')]);
    expect(renderMock.durations).toEqual([600]);
    expect(adapter.windows.map(({ duration }) => duration)).toEqual([1.5, 600]);
  });

  it('renders the tail of an effect that only notes play into', async () => {
    const hook = exportUnder(sourceOf(midiAdapter({ M: 2 })));
    await run(hook, [midiTrack('M')], { createOfflineTrackEffects: () => () => {} });
    // The track through its effects, then the file.
    expect(renderMock.durations).toHaveLength(2);
    for (const duration of renderMock.durations) expect(duration).toBeGreaterThan(62);
    // The mix has the tail too.
    const { length } = tone.players[1].buffer.buffer as InstanceType<typeof FakeAudioBuffer>;
    expect(length / 48000).toBeCloseTo(renderMock.durations[1], 4);
  });

  it('renders with the adapter of the provider it is under', async () => {
    const adapter = midiAdapter();
    const createAdapter = () => ({
      ...recordingAdapter(),
      prepareMidiRender: adapter.prepareMidiRender,
    });
    const hook = renderHook(() => useExportWav(), {
      wrapper: ({ children }: { children: ReactNode }) => (
        <TestProvider createAdapter={createAdapter}>{children}</TestProvider>
      ),
    });
    await run(hook, [midiTrack('M')]);
    expect(adapter.prepareMidiRender).toHaveBeenCalledTimes(1);
    expect(tone.players).toHaveLength(1);
  });

  it('fails when the adapter gives a track an end that is not a time', async () => {
    const { result } = exportUnder(sourceOf(midiAdapter({ M: NaN })));
    await act(async () => {
      const file = result.current.exportWav([midiTrack('M')], [], { autoDownload: false });
      await expect(file).rejects.toThrow('endTime NaN');
    });
    expect(result.current.error).toContain('"M"');
  });

  it('waits for the engine that is being built', async () => {
    const adapter = midiAdapter();
    let arrive!: (adapter: PlayoutAdapter) => void;
    const next = () => new Promise<PlayoutAdapter>((resolve) => (arrive = resolve));
    const { result } = exportUnder({ ...sourceOf(null), next });
    let done = false;
    await act(async () => {
      const file = result.current.exportWav([midiTrack('M')], [], { autoDownload: false });
      void file.then(() => (done = true));
      await new Promise((resolve) => setTimeout(resolve, 5));
      expect(done).toBe(false);
      arrive(adapter as unknown as PlayoutAdapter);
      await file;
    });
    expect(tone.players).toHaveLength(1);
  });

  it('does not wait for an engine without a MIDI track', async () => {
    const next = vi.fn(() => new Promise<never>(() => {}));
    await run(exportUnder({ ...sourceOf(null), next }), [
      audioTrack('A', { audioBuffer: {} as AudioBuffer }),
    ]);
    expect(next).not.toHaveBeenCalled();
  });

  it.each<[string, PlayoutAdapterSource | typeof BLOCKED, string]>([
    ['an adapter that renders none', sourceOf({}), 'has no prepareMidiRender()'],
    ['no engine, its build failed', sourceOf(null), 'there is no playout adapter'],
    ['a MediaElement provider', BLOCKED, 'there is no playout adapter'],
  ])('leaves MIDI out with a warning: %s', async (_name, source, reason) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await run(exportUnder(source), [
      midiTrack('M'),
      midiTrack('empty', { midiNotes: [] }),
      { ...midiTrack('muted'), muted: true },
      { ...audioTrack('A', { audioBuffer: {} as AudioBuffer }) },
    ]);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toContain('"M"');
    expect(warn.mock.calls[0][0]).toContain(reason);
    // The audio track's.
    expect(tone.players).toHaveLength(1);
  });

  it('leaves MIDI out with a warning outside a provider', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await run(
      renderHook(() => useExportWav()),
      [midiTrack('M')]
    );
    expect(warn).toHaveBeenCalledTimes(1);
    expect(tone.players).toHaveLength(0);
    expect(renderMock.durations).toEqual([1]);
  });

  it('still warns and skips a clip with neither audioBuffer nor notes', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await run(exportUnder(sourceOf(midiAdapter())), [audioTrack('P')]);
    expect(warn.mock.calls.flat().join(' ')).toContain('no audioBuffer');
  });

  it('skips a MIDI clip on an audio track, as playback does, with a warning', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const adapter = midiAdapter();
    await run(exportUnder(sourceOf(adapter)), [{ ...midiTrack('M'), kind: 'audio' }]);
    expect(adapter.prepareMidiRender).not.toHaveBeenCalled();
    expect(warn.mock.calls.flat().join(' ')).toContain('Skipping MIDI clip "M-clip"');
  });
});
