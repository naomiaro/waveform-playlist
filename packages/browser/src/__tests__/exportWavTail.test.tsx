// @vitest-environment jsdom
//
// How long `exportWav()` renders and how long its file is (#1305): the content,
// and with effects on until their tail is quiet. The offline render is replaced
// by a fake whose output sounds until `tailEnds` seconds, read when the build
// has run.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const RATE = 1000;

const fake = vi.hoisted(() => ({
  /** For each render: the seconds asked for, and the tracks whose chain was built. */
  renders: [] as Array<{ seconds: number; chains: string[] }>,
  /** Where the sound of each track's chain ends, in seconds. */
  tailEnds: {} as Record<string, number>,
  failing: new Set<string>(),
  chains: [] as string[],
  /** The effects of the hooks' chains built in each render. */
  delays: [] as number[],
  /** Holds the renders back, as an export that runs before them does. */
  gate: Promise.resolve() as Promise<void>,
  /** Clips started in each render. */
  clips: [] as number[],
}));

vi.mock('tone', () => {
  class Node {
    input = { gain: { setValueAtTime() {} } };
    context = { rawContext: {} };
    connect() {
      return this;
    }
    start() {}
    disconnect() {}
    dispose() {}
  }
  const names =
    'Volume Gain ToneAudioBuffer Analyser Reverb Freeverb JCReverb PingPongDelay Chorus ' +
    'Phaser Tremolo Vibrato AutoPanner AutoFilter AutoWah EQ3 Distortion BitCrusher Chebyshev ' +
    'Compressor Limiter Gate StereoWidener';
  return {
    ...Object.fromEntries(names.split(' ').map((name) => [name, class extends Node {}])),
    FeedbackDelay: class extends Node {
      constructor() {
        super();
        if (fake.delays.length > 0) fake.delays[fake.delays.length - 1] += 1;
      }
    },
    Player: class extends Node {
      start() {
        fake.clips[fake.clips.length - 1] += 1;
      }
    },
    connect: () => {},
    disconnect: () => {},
  };
});
vi.mock('@waveform-playlist/playout', () => ({
  getGlobalAudioContext: () => ({ sampleRate: 1000 }),
  getGlobalContext: () => ({}),
  isNativeGlobalContext: () => true,
  // As for a MIDI track without notes.
  midiRingEnd: () => 0,
  midiTrackParts: () => null,
}));
vi.mock('../utils/renderToneOffline', () => ({
  renderToneOffline: async (build: (context: unknown) => Promise<void>, seconds: number) => {
    fake.chains = [];
    await fake.gate;
    fake.clips.push(0);
    fake.delays.push(0);
    await build({ destination: {}, rawContext: {}, transport: { start: () => {} } });
    fake.renders.push({ seconds, chains: fake.chains });
    const end = Math.max(1, ...fake.chains.map((name) => fake.tailEnds[name] ?? 0)) * 1000;
    const buffer = new AudioBuffer({
      length: Math.round(seconds * 1000),
      sampleRate: 1000,
      numberOfChannels: 2,
    });
    for (const channel of [0, 1]) {
      const data = buffer.getChannelData(channel);
      // Up and down: a constant level would not count as sound.
      for (let i = 0; i < Math.min(end, data.length); i++) data[i] = i % 2 ? 0.5 : -0.5;
    }
    return buffer;
  },
}));
vi.mock('../utils/wavEncoder', () => ({ encodeWav: () => new Blob(), downloadBlob: () => {} }));
vi.mock('@waveform-playlist/core', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@waveform-playlist/core')>()),
  createPanStage: () => ({ input: {}, output: {} }),
}));

import { renderHook, act } from '@testing-library/react';
import { exportFramesPast, exportRenderFrames } from '@waveform-playlist/core';
import type { AudioClip, ClipTrack } from '@waveform-playlist/core';
import { useExportWav, type ExportOptions } from '../hooks/useExportWav';
import { useDynamicEffects } from '../hooks/useDynamicEffects';
import { useTrackDynamicEffects } from '../hooks/useTrackDynamicEffects';
import { FakeAudioBuffer } from './helpers/fakeAudioBuffer';

/** What a render of one second of content with a tail asks for. */
const WITH_TAIL = exportRenderFrames(RATE, RATE) / RATE;
const LONGEST_TAIL = (exportRenderFrames(0, RATE) - exportFramesPast(0, RATE)) / RATE;

const track = (id: string) =>
  ({
    id,
    name: id,
    clips: [{ id: id + '-clip', start: 0, duration: 1, offset: 0, gain: 1, audioBuffer: {} }],
    muted: false,
    soloed: false,
    volume: 1,
    pan: 0,
  }) as unknown as ClipTrack;
const muted = { muted: true, soloed: false, volume: 1, pan: 0 };

/** An app's own offline function, which says which chain it is. */
const chain = (name: string) => () => {
  if (fake.failing.has(name)) throw new Error(name + ' failed');
  fake.chains.push(name);
};
const trackChains =
  (...ids: string[]) =>
  (id: string) =>
    ids.includes(id) ? chain(id) : undefined;

async function exported(
  options: ExportOptions,
  tracks = [track('A'), track('B')],
  states: Parameters<ReturnType<typeof useExportWav>['exportWav']>[1] = []
) {
  const { result } = renderHook(() => useExportWav());
  let file!: Awaited<ReturnType<typeof result.current.exportWav>>;
  await act(async () => {
    file = await result.current.exportWav(tracks, states, { autoDownload: false, ...options });
  });
  expect(file.duration).toBe(file.audioBuffer.length / RATE);
  return file.duration;
}

beforeEach(() => vi.stubGlobal('AudioBuffer', FakeAudioBuffer));
afterEach(() => {
  fake.renders.length = 0;
  fake.clips.length = 0;
  fake.delays.length = 0;
  fake.gate = Promise.resolve();
  fake.tailEnds = {};
  fake.failing.clear();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('the length of the mix', () => {
  it('without effects it is the content, and no more is rendered', async () => {
    expect(await exported({})).toBe(1);
    expect(fake.renders).toEqual([{ seconds: 1, chains: [] }]);
  });

  it('with effects it runs on until the tail is quiet, at most the longest tail', async () => {
    fake.tailEnds = { master: 4.5 };
    expect(await exported({ effectsFunction: chain('master') })).toBe(4.5);
    expect(fake.renders).toEqual([{ seconds: WITH_TAIL, chains: ['master'] }]);

    fake.tailEnds = { A: 1000 };
    expect(await exported({ createOfflineTrackEffects: trackChains('A') })).toBe(1 + LONGEST_TAIL);
  });

  it('the effects of a muted track add nothing', async () => {
    fake.tailEnds = { A: 4 };
    const options = { createOfflineTrackEffects: trackChains('A') };
    expect(await exported(options, undefined, [muted])).toBe(1);
    expect(fake.renders).toEqual([{ seconds: 1, chains: [] }]);
  });

  it('the functions of the effects hooks count when their chain has an active effect', async () => {
    const { result } = renderHook(() => ({
      master: useDynamicEffects(),
      tracks: useTrackDynamicEffects(),
    }));
    const { master, tracks } = result.current;
    const options = {
      effectsFunction: master.createOfflineEffectsFunction(),
      createOfflineTrackEffects: tracks.createOfflineTrackEffectsFunction,
    };
    const seconds = async () => {
      fake.renders.length = 0;
      await exported(options);
      return fake.renders.map((render) => render.seconds);
    };
    expect(await seconds()).toEqual([1]);

    await act(() => master.addEffect('feedbackDelay'));
    expect(await seconds()).toEqual([WITH_TAIL]);
    act(() => master.toggleBypass(master.effects.getSnapshot()[0].instanceId));
    expect(await seconds()).toEqual([1]);

    await act(() => tracks.addEffectToTrack('B', 'feedbackDelay'));
    expect(await seconds()).toEqual([WITH_TAIL]);
  });
});

describe('an export renders the chains as they were when it started (#1305)', () => {
  const started = async (during: 'add' | 'clear', trackId?: string) => {
    const { result } = renderHook(() => ({
      exporter: useExportWav(),
      master: useDynamicEffects(),
    }));
    const { master, exporter } = result.current;
    if (during === 'clear') await act(() => master.addEffect('feedbackDelay'));
    let open!: () => void;
    fake.gate = new Promise((resolve) => (open = resolve));
    await act(async () => {
      const file = exporter.exportWav([track('A'), track('B')], [], {
        autoDownload: false,
        trackId,
        effectsFunction: master.createOfflineEffectsFunction(),
      });
      if (during === 'add') await master.addEffect('feedbackDelay');
      else master.clearAllEffects();
      open();
      await file;
    });
    return [fake.renders.map(({ seconds }) => seconds), fake.delays];
  };

  it('an effect added while it waits is not in it', async () => {
    expect(await started('add')).toEqual([[1], [0]]);
  });

  it("an effect removed while it waits is, in one track's measuring render too", async () => {
    const [, delays] = await started('clear', 'A');
    expect(delays).toEqual([1, 1]);
  });
});

describe('an effect with nothing to play into it adds no tail (#1305)', () => {
  it('a track without clips, or whose clips have no audio', async () => {
    fake.tailEnds = { A: 4 };
    const [clip] = track('A').clips;
    for (const clips of [[], [{ ...clip, audioBuffer: undefined }]]) {
      fake.renders.length = 0;
      const options = { createOfflineTrackEffects: trackChains('A') };
      expect(await exported(options, [{ ...track('A'), clips }, track('B')])).toBe(1);
      expect(fake.renders).toEqual([{ seconds: 1, chains: ['A'] }]);
    }
  });

  it('a MIDI track without notes', async () => {
    fake.tailEnds = { A: 4 };
    const [clip] = track('A').clips;
    const clips = [{ ...clip, audioBuffer: undefined, midiNotes: [] }];
    const options = { createOfflineTrackEffects: trackChains('A') };
    const midi = { ...track('A'), kind: 'midi' as const, clips };
    expect(await exported(options, [midi, track('B')])).toBe(1);
    expect(fake.renders).toEqual([{ seconds: 1, chains: ['A'] }]);
  });

  it('a master effect with every track muted', async () => {
    fake.tailEnds = { master: 4 };
    expect(await exported({ effectsFunction: chain('master') }, undefined, [muted, muted])).toBe(1);
    expect(fake.renders).toEqual([{ seconds: 1, chains: ['master'] }]);
  });
});

it('content shorter than half a sample is refused (#1305)', async () => {
  const [clip] = track('A').clips;
  const short = { ...track('A'), clips: [{ ...clip, duration: 0.0004 }] };
  await expect(exported({}, [short])).rejects.toThrow('Nothing to export');
  await expect(exported({ duration: 0.0004 })).rejects.toThrow('Nothing to export');
  expect(fake.renders).toEqual([]);
});

describe("one track's file has the length of the mix", () => {
  const options = { createOfflineTrackEffects: trackChains('B') };

  it('a track without effects is as long as the mix with the tail of another', async () => {
    fake.tailEnds = { B: 3 };
    expect(await exported({ ...options, trackId: 'A' })).toBe(3);
    // The mix is measured with the tracks that ring, then A is rendered.
    expect(fake.renders).toEqual([
      { seconds: WITH_TAIL, chains: ['B'] },
      { seconds: 3, chains: [] },
    ]);
  });

  it('the only track with a tail is rendered once', async () => {
    fake.tailEnds = { B: 3 };
    expect(await exported({ ...options, trackId: 'B' })).toBe(3);
    expect(fake.renders).toHaveLength(1);
  });

  it('under a master effect every audible track is measured', async () => {
    fake.tailEnds = { master: 2.5, B: 3 };
    const both = { ...options, effectsFunction: chain('master') };
    for (const trackId of [undefined, 'A', 'B']) {
      expect(await exported({ ...both, trackId })).toBe(3);
    }
    // The mix; then the mix and the track, for each.
    expect(fake.clips).toEqual([2, 2, 1, 2, 1]);
  });

  it('a muted track with a longer tail than the mix is cut there, with a fade', async () => {
    fake.tailEnds = { B: 3 };
    const { result } = renderHook(() => useExportWav());
    let data!: Float32Array;
    await act(async () => {
      const file = await result.current.exportWav([track('A'), track('B')], [undefined, muted], {
        ...options,
        trackId: 'B',
        autoDownload: false,
      });
      data = file.audioBuffer.getChannelData(0);
    });
    expect(data).toHaveLength(RATE);
    expect(data[RATE - 1]).toBe(0);
  });

  it('a mix that cannot be rendered leaves the file its own length, with a warning', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    fake.failing.add('B');
    fake.tailEnds = { A: 2 };
    const chains = { createOfflineTrackEffects: trackChains('A', 'B') };
    expect(await exported({ ...chains, trackId: 'A' })).toBe(2);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toContain('B failed');
  });
});

describe('a given duration (#1305)', () => {
  const options = {
    effectsFunction: chain('master'),
    createOfflineTrackEffects: trackChains('A', 'B'),
  };

  it('is exact, for the mix and for one track, with one render of that length', async () => {
    fake.tailEnds = { master: 5 };
    for (const [duration, trackId] of [
      [0.5, undefined],
      [3, undefined],
      [3, 'A'],
      [80, 'A'],
    ] as const) {
      fake.renders.length = 0;
      expect(await exported({ ...options, duration, trackId })).toBe(duration);
      expect(fake.renders.map(({ seconds }) => seconds)).toEqual([duration]);
    }
  });

  it('a clip or a tail it cuts off is not faded, as in <daw-editor>', async () => {
    fake.tailEnds = { master: 5 };
    const { result } = renderHook(() => useExportWav());
    await act(async () => {
      const file = await result.current.exportWav([track('A')], [], {
        ...options,
        duration: 0.5,
        autoDownload: false,
      });
      expect(Array.from(file.audioBuffer.getChannelData(0).slice(-2))).toEqual([-0.5, 0.5]);
    });
  });

  it("the mix's duration, given to each track, makes files of one length", async () => {
    fake.tailEnds = { master: 2.345 };
    const duration = await exported(options);
    fake.tailEnds = { master: 2.5 };
    for (const trackId of ['A', 'B']) {
      expect(await exported({ ...options, trackId, duration })).toBe(duration);
    }
    expect(fake.renders).toHaveLength(3);
  });

  it('null is not given; another value is refused before the export starts', async () => {
    expect(await exported({ duration: null as never })).toBe(1);
    const { result } = renderHook(() => useExportWav());
    for (const duration of [0, -1, NaN, Infinity, '5' as never]) {
      await act(async () => {
        await expect(result.current.exportWav([track('A')], [], { duration })).rejects.toThrow(
          'duration must be a finite number of seconds above 0'
        );
      });
    }
    expect(result.current.error).toContain('got the string "5"');
    expect(fake.renders).toHaveLength(1);
  });

  it('is rendered without clips or tracks too, as in <daw-editor>', async () => {
    expect(await exported({ duration: 2 }, [{ ...track('A'), clips: [] }])).toBe(2);
    expect(await exported({ duration: 2 }, [])).toBe(2);
  });
});

it('tracks without clips are refused, as in <daw-editor>', async () => {
  const { result } = renderHook(() => useExportWav());
  const empty = { ...track('A'), clips: [] as AudioClip[] };
  await act(async () => {
    await expect(result.current.exportWav([empty], [])).rejects.toThrow('No clips to export');
  });
  expect(result.current.error).toBe('No clips to export');
  expect(fake.renders).toEqual([]);
});
