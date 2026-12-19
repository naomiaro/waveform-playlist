// @vitest-environment jsdom
//
// Repro for #759: a MIDI clip has no audioBuffer, so useExportWav's per-clip
// loop skipped it ("no audioBuffer for export") and a MIDI track exported as
// silence. The export must build the same MIDI tracks live playback uses
// (MidiToneTrack, or SoundFontToneTrack when a loaded SoundFont cache is
// given) inside the offline render, routed into the track's input stage.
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

vi.mock('@waveform-playlist/playout', () => {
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
    getGlobalAudioContext: () => ({ sampleRate: 48000 }),
    MidiToneTrack: FakeMidiToneTrack,
    SoundFontToneTrack: FakeSoundFontToneTrack,
  };
});

vi.mock('../utils/renderToneOffline', () => ({
  renderToneOffline: async (build: (context: unknown) => Promise<void>) => {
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
import { useExportWav } from '../hooks/useExportWav';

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

  it('uses SoundFontToneTrack when a loaded SoundFont cache is given', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { result } = renderHook(() => useExportWav());
    const cache = { isLoaded: true } as unknown as SoundFontCache;

    await act(async () => {
      await result.current.exportWav([midiTrack('M', { midiProgram: 42 })], [], {
        autoDownload: false,
        soundFontCache: cache,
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
      const { result } = renderHook(() => useExportWav());

      await act(async () => {
        await result.current.exportWav([{ ...midiTrack('M'), panLaw: 'stereo' }], [], {
          autoDownload: false,
          soundFontCache: { isLoaded } as SoundFontCache,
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
});
