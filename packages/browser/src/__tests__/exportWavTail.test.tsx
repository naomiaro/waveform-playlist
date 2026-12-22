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
    'Volume Gain ToneAudioBuffer Analyser Reverb Freeverb JCReverb FeedbackDelay PingPongDelay Chorus ' +
    'Phaser Tremolo Vibrato AutoPanner AutoFilter AutoWah EQ3 Distortion BitCrusher Chebyshev ' +
    'Compressor Limiter Gate StereoWidener';
  return {
    ...Object.fromEntries(names.split(' ').map((name) => [name, class extends Node {}])),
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
}));
vi.mock('../utils/renderToneOffline', () => ({
  renderToneOffline: async (build: (context: unknown) => Promise<void>, seconds: number) => {
    fake.chains = [];
    fake.clips.push(0);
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
import { MAX_EXPORT_TAIL_SECONDS, exportRenderFrames } from '@waveform-playlist/core';
import type { AudioClip, ClipTrack } from '@waveform-playlist/core';
import { useExportWav, type ExportOptions } from '../hooks/useExportWav';
import { useDynamicEffects } from '../hooks/useDynamicEffects';
import { useTrackDynamicEffects } from '../hooks/useTrackDynamicEffects';
import { FakeAudioBuffer } from './helpers/fakeAudioBuffer';

/** What a render of one second of content with a tail asks for. */
const WITH_TAIL = exportRenderFrames(RATE, RATE) / RATE;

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
    expect(await exported({ createOfflineTrackEffects: trackChains('A') })).toBe(
      1 + MAX_EXPORT_TAIL_SECONDS
    );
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

it('tracks without clips are refused, as in <daw-editor>', async () => {
  const { result } = renderHook(() => useExportWav());
  const empty = { ...track('A'), clips: [] as AudioClip[] };
  await act(async () => {
    await expect(result.current.exportWav([empty], [])).rejects.toThrow('No clips to export');
  });
  expect(result.current.error).toBe('No clips to export');
  expect(fake.renders).toEqual([]);
});
