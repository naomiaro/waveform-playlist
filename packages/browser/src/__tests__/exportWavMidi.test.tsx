// @vitest-environment jsdom
//
// Repro for #759: a MIDI clip has no audioBuffer, so useExportWav's per-clip
// loop skipped it ("no audioBuffer for export") and a MIDI track exported as
// silence. The export must build the same MIDI tracks live playback uses
// (MidiToneTrack, or SoundFontToneTrack when the provider's adapter has a
// loaded SoundFont) inside the offline render, routed into the track's input
// stage.
import { describe, it, expect, vi, afterEach } from 'vitest';

const built = vi.hoisted(() => ({
  midiTracks: [] as Array<{
    clips: unknown;
    track: unknown;
    destination: unknown;
    preFaderDestination?: boolean;
  }>,
  soundFontTracks: [] as Array<{
    clips: unknown;
    track: unknown;
    destination: unknown;
    preFaderDestination?: boolean;
    programNumber?: number;
    isPercussion?: boolean;
  }>,
  disposed: 0,
}));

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
  class Player extends MockNode {
    start() {}
  }
  class ToneAudioBuffer {}
  return { MockNode, Volume, Gain, Player, ToneAudioBuffer, volumes, gains };
});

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
  // playout's length of a synth's release.
  Synth: { getDefaults: () => ({ envelope: { release: 1 } }) },
  Volume: tone.Volume,
  Gain: tone.Gain,
  Player: tone.Player,
  ToneAudioBuffer: tone.ToneAudioBuffer,
  connect: (
    source: (typeof native.mergers)[number],
    destination: (typeof native.mergers)[number]
  ) => source.connect(destination),
}));

vi.mock('@waveform-playlist/playout', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@waveform-playlist/playout')>();
  class FakeMidiToneTrack {
    constructor(options: {
      clips: unknown;
      track: unknown;
      destination?: unknown;
      preFaderDestination?: boolean;
    }) {
      built.midiTracks.push({
        clips: options.clips,
        track: options.track,
        destination: options.destination,
        preFaderDestination: options.preFaderDestination,
      });
    }
    dispose() {
      built.disposed += 1;
    }
  }
  class FakeSoundFontToneTrack {
    constructor(options: {
      clips: unknown;
      track: unknown;
      destination?: unknown;
      preFaderDestination?: boolean;
      programNumber?: number;
      isPercussion?: boolean;
    }) {
      built.soundFontTracks.push({
        clips: options.clips,
        track: options.track,
        destination: options.destination,
        preFaderDestination: options.preFaderDestination,
        programNumber: options.programNumber,
        isPercussion: options.isPercussion,
      });
    }
    dispose() {
      built.disposed += 1;
    }
  }
  return {
    ...actual,
    getGlobalAudioContext: () => ({ sampleRate: 48000 }),
    MidiToneTrack: FakeMidiToneTrack,
    SoundFontToneTrack: FakeSoundFontToneTrack,
  };
});

vi.mock('../utils/renderToneOffline', () => ({
  renderToneOffline: async (build: (context: unknown) => Promise<void>, duration: number) => {
    renderMock.durations.push(duration);
    const destination = {};
    renderMock.destinations.push(destination);
    await build({ destination, rawContext: native.context, transport: { start: () => {} } });
    return { length: 1, numberOfChannels: 1, sampleRate: 48000 } as unknown as AudioBuffer;
  },
}));
vi.mock('../utils/wavEncoder', () => ({
  encodeWav: () => new Blob(),
  downloadBlob: () => {},
}));
import { renderHook, act } from '@testing-library/react';
import type { AudioClip, ClipTrack } from '@waveform-playlist/core';
import type { SoundFontCache } from '@waveform-playlist/playout';
import type { PlayoutAdapter } from '@waveform-playlist/engine';
import type { ReactNode } from 'react';
import { BLOCKED, PlayoutAdapterContext } from '../contexts/providerContexts';
import { useExportWav } from '../hooks/useExportWav';

/** `useExportWav()` under a provider whose adapter is `adapter`. */
function exportUnder(adapter: Partial<PlayoutAdapter> | null) {
  const ref = { current: adapter as PlayoutAdapter | null };
  const wrapper = ({ children }: { children: ReactNode }) => (
    <PlayoutAdapterContext value={ref}>{children}</PlayoutAdapterContext>
  );
  return renderHook(() => useExportWav(), { wrapper });
}

/** A Tone adapter as far as `isToneAdapter` and the export read it. */
const toneAdapter = (soundFontCache: SoundFontCache | undefined) =>
  ({ setSoundFontCache() {}, soundFontCache }) as Partial<PlayoutAdapter>;

const NOTE = { midi: 60, name: 'C4', time: 0, duration: 0.5, velocity: 0.9, channel: 0 };

function midiTrack(id: string, clipFields: Partial<AudioClip> = {}): ClipTrack {
  const clip = {
    id: id + '-clip',
    start: 0,
    duration: 1,
    offset: 0,
    midiNotes: [NOTE],
    ...clipFields,
  } as AudioClip;
  return {
    id,
    name: id,
    kind: 'midi',
    clips: [clip],
    muted: false,
    soloed: false,
    volume: 1,
    pan: 0,
  } as ClipTrack;
}

afterEach(() => {
  built.midiTracks.length = 0;
  built.soundFontTracks.length = 0;
  built.disposed = 0;
  tone.volumes.length = 0;
  tone.gains.length = 0;
  renderMock.destinations.length = 0;
  renderMock.durations.length = 0;
  native.splitters.length = 0;
  native.mergers.length = 0;
  vi.restoreAllMocks();
});

describe('exportWav renders MIDI clips (#759)', () => {
  it('builds a MidiToneTrack for a MIDI clip instead of skipping it', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { result } = renderHook(() => useExportWav());

    await act(async () => {
      await result.current.exportWav([midiTrack('M')], [], { autoDownload: false });
    });

    expect(built.midiTracks).toHaveLength(1);
    expect(built.midiTracks[0].clips).toEqual([
      { notes: [NOTE], startTime: 0, duration: 1, offset: 0 },
    ]);
    expect(built.midiTracks[0].preFaderDestination).toBe(true);
    // The MIDI clip is rendered, not reported as skipped.
    expect(warn.mock.calls.flat().join(' ')).not.toContain('no audioBuffer');
    // The offline track is disposed after the render.
    expect(built.disposed).toBe(1);
  });

  it('uses the SoundFont the playback adapter has', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const cache = { isLoaded: true, getAudioBuffer: () => null } as unknown as SoundFontCache;
    const { result } = exportUnder(toneAdapter(cache));

    await act(async () => {
      await result.current.exportWav([midiTrack('M', { midiProgram: 42 })], [], {
        autoDownload: false,
      });
    });

    expect(built.soundFontTracks).toHaveLength(1);
    expect(built.soundFontTracks[0].programNumber).toBe(42);
    expect(built.soundFontTracks[0].isPercussion).toBe(false);
    expect(built.soundFontTracks[0].preFaderDestination).toBe(true);
    expect(built.midiTracks).toHaveLength(0);
  });

  it.each([false, true])(
    'routes voices through one pre-fader input (SoundFont loaded: %s)',
    async (isLoaded) => {
      vi.spyOn(console, 'warn').mockImplementation(() => {});
      const cache = { isLoaded, getAudioBuffer: () => null } as unknown as SoundFontCache;
      const { result } = exportUnder(toneAdapter(cache));

      await act(async () => {
        await result.current.exportWav([{ ...midiTrack('M'), panLaw: 'stereo' }], [], {
          autoDownload: false,
        });
      });

      const voices = isLoaded ? built.soundFontTracks : built.midiTracks;
      expect(voices).toHaveLength(1);
      expect(voices[0].preFaderDestination).toBe(true);
      expect(native.splitters).toHaveLength(1);
      expect(native.mergers).toHaveLength(1);
      const [split] = native.splitters;
      const [merge] = native.mergers;
      const [ll, lr, rl, rr] = split.connections;
      expect(ll.gain.value + rl.gain.value).toBeCloseTo(Math.SQRT1_2);
      expect(lr.gain.value + rr.gain.value).toBeCloseTo(Math.SQRT1_2);
      for (const edge of split.connections) expect(edge.connections[0]).toBe(merge);
      // Master is the first Volume, the track's Volume the second.
      expect(tone.volumes).toHaveLength(2);
      const [masterVolume, trackVolume] = tone.volumes;
      expect(trackVolume.connections).toHaveLength(1);
      expect((trackVolume.connections[0] as typeof split).connections[0]).toBe(split);
      const mute = tone.gains.find((gain) => gain.connections.includes(masterVolume));
      expect(mute).toBeDefined();
      expect(merge.connections[0]).toBe(mute);
      expect(masterVolume.connections).toContain(renderMock.destinations[0]);
      // The track input is the Gain renderOffline connected into trackVolume.
      const trackInputs = tone.gains.filter((gain) => gain.connections.includes(trackVolume));
      expect(trackInputs).toHaveLength(1);
      expect(voices[0].destination).toBe(trackInputs[0]);
      expect(voices[0].destination).not.toBe(renderMock.destinations[0]);
      expect(voices[0].destination).not.toBe(masterVolume);
    }
  );

  it('skips an empty MIDI clip without reporting a missing audio buffer', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { result } = renderHook(() => useExportWav());

    await act(async () => {
      await result.current.exportWav([midiTrack('empty', { midiNotes: [] })], [], {
        autoDownload: false,
      });
    });

    expect(built.midiTracks).toHaveLength(0);
    expect(built.soundFontTracks).toHaveLength(0);
    expect(warn.mock.calls.flat().join(' ')).not.toContain('no audioBuffer');
  });

  it('still warns and skips a clip with neither audioBuffer nor notes', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { result } = renderHook(() => useExportWav());
    const peaksOnly = {
      id: 'P',
      name: 'P',
      kind: 'audio',
      clips: [{ id: 'p-clip', start: 0, duration: 1, offset: 0 } as AudioClip],
      muted: false,
      soloed: false,
      volume: 1,
      pan: 0,
    } as ClipTrack;

    await act(async () => {
      await result.current.exportWav([peaksOnly], [], { autoDownload: false });
    });

    expect(built.midiTracks).toHaveLength(0);
    expect(warn.mock.calls.flat().join(' ')).toContain('no audioBuffer');
  });

  it('reads the SoundFont when the export starts, not when the hook renders', async () => {
    const ref = { current: toneAdapter(undefined) as PlayoutAdapter };
    const { result } = renderHook(() => useExportWav(), {
      wrapper: ({ children }) => (
        <PlayoutAdapterContext value={ref}>{children}</PlayoutAdapterContext>
      ),
    });
    const cache = { isLoaded: true, getAudioBuffer: () => null } as unknown as SoundFontCache;
    ref.current = toneAdapter(cache) as PlayoutAdapter;
    await act(async () => {
      await result.current.exportWav([midiTrack('M')], [], { autoDownload: false });
    });
    expect(built.soundFontTracks).toHaveLength(1);
  });

  it('uses the synths for an adapter with no SoundFont, and inside a MediaElement provider', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const native = exportUnder({});
    const blocked = renderHook(() => useExportWav(), {
      wrapper: ({ children }) => (
        <PlayoutAdapterContext value={BLOCKED}>{children}</PlayoutAdapterContext>
      ),
    });
    for (const { result } of [native, blocked]) {
      await act(async () => {
        await result.current.exportWav([midiTrack('M')], [], { autoDownload: false });
      });
    }
    expect(built.midiTracks).toHaveLength(2);
    expect(built.soundFontTracks).toHaveLength(0);
    expect(warn).not.toHaveBeenCalled();
  });

  it('warns when the engine is not ready, for MIDI tracks alone', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { result } = exportUnder(null);
    const audio = { ...midiTrack('A'), kind: 'audio', clips: [] } as ClipTrack;
    await act(async () => {
      await result.current.exportWav([audio], [], { autoDownload: false });
    });
    expect(warn).not.toHaveBeenCalled();
    await act(async () => {
      await result.current.exportWav([midiTrack('M')], [], { autoDownload: false });
    });
    expect(warn.mock.calls.flat().join(' ')).toContain('before the playback engine was ready');
    expect(built.midiTracks).toHaveLength(1);
  });

  it('places the voices at the start of the track’s first clip', async () => {
    const { result } = renderHook(() => useExportWav());
    const track = midiTrack('M', { start: 3, offset: 0.25 });
    const second = { ...track.clips[0], id: 'second', start: 5 };
    await act(async () => {
      await result.current.exportWav([{ ...track, clips: [second, ...track.clips] }], [], {
        autoDownload: false,
      });
    });
    expect(built.midiTracks[0].track).toMatchObject({ startTime: 3, endTime: 6, gain: 1 });
    expect(built.midiTracks[0].clips).toMatchObject([
      { startTime: 2, offset: 0.25 },
      { startTime: 0, offset: 0.25 },
    ]);
  });

  it('lasts until the last note has faded out, with one length for the mix and each track', async () => {
    const { result } = renderHook(() => useExportWav());
    // The note ends with its clip at 1 s; the synth rings for 1 s more.
    const ringing = midiTrack('M', { midiNotes: [{ ...NOTE, duration: 1 }] });
    const short = midiTrack('S', { duration: 0.25 });
    for (const trackId of [undefined, 'M', 'S']) {
      await act(async () => {
        await result.current.exportWav([ringing, short], [], { autoDownload: false, trackId });
      });
    }
    expect(renderMock.durations).toHaveLength(3);
    for (const duration of renderMock.durations) expect(duration).toBeCloseTo(2.1, 9);
  });

  it('keeps the length of the timeline when no note rings past it', async () => {
    const { result } = renderHook(() => useExportWav());
    await act(async () => {
      await result.current.exportWav([midiTrack('M', { duration: 5 })], [], {
        autoDownload: false,
      });
    });
    expect(renderMock.durations[0]).toBeCloseTo(5.1, 9);
  });

  it('skips a MIDI clip on an audio track, as playback does, with a warning', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { result } = renderHook(() => useExportWav());
    await act(async () => {
      await result.current.exportWav([{ ...midiTrack('M'), kind: 'audio' }], [], {
        autoDownload: false,
      });
    });
    expect(built.midiTracks).toHaveLength(0);
    expect(warn.mock.calls.flat().join(' ')).toContain('Skipping MIDI clip "M-clip"');
  });
});
