// @vitest-environment jsdom
//
// The WAV export of MIDI tracks (#759): the playout adapter of the provider
// renders their notes (`prepareMidiRender`), and the export plays that buffer
// into the track's input stage, before its effects, volume and pan.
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
}));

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
    // Silent, so an effect's tail ends with the content.
    const samples = new Float32Array(Math.round(duration * 48000));
    return {
      length: samples.length,
      numberOfChannels: 1,
      sampleRate: 48000,
      getChannelData: () => samples,
    } as unknown as AudioBuffer;
  },
}));
vi.mock('../utils/wavEncoder', () => ({
  encodeWav: () => new Blob(),
  downloadBlob: () => {},
}));
import { renderHook, act } from '@testing-library/react';
import type { AudioClip, ClipTrack } from '@waveform-playlist/core';
import type { MidiRenderWindow, PlayoutAdapter } from '@waveform-playlist/engine';
import type { ReactNode } from 'react';
import {
  BLOCKED,
  PlayoutAdapterContext,
  type PlayoutAdapterSource,
} from '../contexts/providerContexts';
import { useExportWav, type ExportOptions } from '../hooks/useExportWav';
import { recordingAdapter, TestProvider } from './helpers/arrangementProvider';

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
});

/** An adapter that renders MIDI: the notes of each track end where `ends` says, else at 1 s. */
function midiAdapter(ends: Record<string, number> = {}) {
  const windows: Array<{ id: string } & MidiRenderWindow> = [];
  const buffers = new Map<string, object>();
  const prepareMidiRender: NonNullable<PlayoutAdapter['prepareMidiRender']> = vi.fn(({ id }) => ({
    endTime: ends[id] ?? 1,
    render: async (window: MidiRenderWindow) => {
      order.push(id);
      windows.push({ id, ...window });
      const buffer = { notesOf: id };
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

const NOTE = { midi: 60, name: 'C4', time: 0, duration: 0.5, velocity: 0.9, channel: 0 };

function midiTrack(id: string, clipFields: Partial<AudioClip> = {}) {
  const clip = {
    id: id + '-clip',
    start: 0,
    duration: 1,
    offset: 0,
    sourceDuration: 1,
    gain: 1,
    midiNotes: [NOTE],
    ...clipFields,
  } satisfies AudioClip;
  return {
    id,
    name: id,
    kind: 'midi',
    clips: [clip],
    muted: false,
    soloed: false,
    volume: 1,
    pan: 0,
  } satisfies ClipTrack;
}

const audioTrack = (id: string, clipFields: Partial<AudioClip> = {}) =>
  ({
    ...midiTrack(id, { midiNotes: undefined, ...clipFields }),
    kind: 'audio',
  }) satisfies ClipTrack;

afterEach(() => {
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
    expect(tone.players[0].buffer.buffer).toBe(adapter.buffers.get('M'));
    expect(tone.players[0].starts).toEqual([[0]]);
    expect(warn).not.toHaveBeenCalled();
  });

  it('goes through the track’s own chain once, with the mono pan law', async () => {
    await run(exportUnder(sourceOf(midiAdapter())), [{ ...midiTrack('M'), panLaw: 'stereo' }]);

    expect(native.splitters).toHaveLength(1);
    expect(native.mergers).toHaveLength(1);
    const [split] = native.splitters;
    const [merge] = native.mergers;
    const [ll, lr, rl, rr] = split.connections;
    expect(ll.gain.value + rl.gain.value).toBeCloseTo(Math.SQRT1_2);
    expect(lr.gain.value + rr.gain.value).toBeCloseTo(Math.SQRT1_2);
    // Master is the first Volume, the track's Volume the second.
    expect(tone.volumes).toHaveLength(2);
    const [masterVolume, trackVolume] = tone.volumes;
    expect((trackVolume.connections[0] as typeof split).connections[0]).toBe(split);
    const mute = tone.gains.find((gain) => gain.connections.includes(masterVolume));
    expect(mute).toBeDefined();
    expect(merge.connections[0]).toBe(mute);
    // The track input is the Gain renderOffline connected into trackVolume.
    const trackInputs = tone.gains.filter((gain) => gain.connections.includes(trackVolume));
    expect(trackInputs).toHaveLength(1);
    expect(tone.players[0].connections).toEqual([trackInputs[0]]);
  });

  it('goes through the effects of the track', async () => {
    const effects = vi.fn();
    await run(exportUnder(sourceOf(midiAdapter())), [midiTrack('M')], {
      duration: 1,
      createOfflineTrackEffects: () => effects,
    });
    expect(effects).toHaveBeenCalledTimes(1);
    const [input] = effects.mock.calls[0];
    expect(tone.players[0].connections).toEqual([input]);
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

  describe('with effects', () => {
    class Cut {
      getChannelData = () => new Float32Array(0);
      copyToChannel() {}
      constructor(readonly options: AudioBufferOptions) {}
    }
    beforeEach(() => vi.stubGlobal('AudioBuffer', Cut));
    afterEach(() => vi.unstubAllGlobals());
    const createOfflineTrackEffects = () => () => {};

    it('renders the tail of an effect that only notes play into', async () => {
      const hook = exportUnder(sourceOf(midiAdapter({ M: 2 })));
      await run(hook, [midiTrack('M')], { createOfflineTrackEffects });
      expect(renderMock.durations).toHaveLength(1);
      expect(renderMock.durations[0]).toBeGreaterThan(62);
    });

    it('renders the notes of a track once, also when the mix is rendered for its length', async () => {
      const adapter = midiAdapter();
      await run(exportUnder(sourceOf(adapter)), [midiTrack('M'), midiTrack('N')], {
        trackId: 'M',
        createOfflineTrackEffects,
      });
      expect(order).toEqual(['M', 'N', 'build', 'build']);
      expect(tone.players).toHaveLength(3);
      expect(tone.players[2].buffer.buffer).toBe(adapter.buffers.get('M'));
    });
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
    const { result } = exportUnder({ next });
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
    await run(exportUnder({ next }), [audioTrack('A', { audioBuffer: {} as AudioBuffer })]);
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
