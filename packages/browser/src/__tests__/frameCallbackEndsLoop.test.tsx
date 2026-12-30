// @vitest-environment jsdom
//
// A frame callback (`registerFrameCallback`) can pause, stop or start playback:
// an app that stops at a marker does it there. The frame it runs in is over
// then: the loop must not go on from it, under either provider (`<daw-editor>`'s
// `AnimationController` has the same rule).
import './jsdom-polyfills'; // must be first — sets globals the import graph needs
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, act, waitFor, cleanup } from '@testing-library/react';
import React from 'react';
import WaveformData from 'waveform-data';
import { createAnnotationStore } from '@waveform-playlist/core';
import type { ClipTrack } from '@waveform-playlist/core';
import type { MediaElementPlayout } from '@waveform-playlist/media-element-playout';
import { recordingAdapter, TestProvider } from './helpers/arrangementProvider';
import { MediaElementProvider } from '../MediaElementProvider';
import {
  useActiveAnnotation,
  useIsPlaying,
  usePlaybackControls,
  usePlaybackPhaseContext,
  usePlaybackRefs,
} from '../contexts/providerContexts';

const SECONDS = 20;
const ANNOTATIONS = createAnnotationStore([{ id: 'a', start: 5, end: 9, lines: ['a'] }]);

let probe: {
  canPlay: boolean;
  phase: ReturnType<typeof usePlaybackPhaseContext>['phase'];
  playingAnnotationId: string | null;
  controls: ReturnType<typeof usePlaybackControls>;
  refs: ReturnType<typeof usePlaybackRefs>;
};
const Probe: React.FC = () => {
  probe = {
    canPlay: useIsPlaying().canPlay,
    phase: usePlaybackPhaseContext().phase,
    playingAnnotationId: useActiveAnnotation().playingAnnotationId,
    controls: usePlaybackControls(),
    refs: usePlaybackRefs(),
  };
  return null;
};

/** The player under a provider: its clock, and where it last started to play. */
interface Player {
  setTime(seconds: number): void;
  lastStart(): number;
}

function mountWebAudio(): Player {
  const adapter = recordingAdapter();
  const track = {
    kind: 'audio',
    id: 't',
    name: 't',
    clips: [{ id: 'c', start: 0, duration: SECONDS, offset: 0 }],
    muted: false,
    soloed: false,
    volume: 1,
    pan: 0,
  } as unknown as ClipTrack;
  render(
    <TestProvider
      tracks={[track]}
      sampleRate={48000}
      createAdapter={() => adapter}
      annotationStore={ANNOTATIONS}
    >
      <Probe />
    </TestProvider>
  );
  return {
    setTime: adapter.setTime,
    lastStart: () => {
      const plays = adapter.calls.filter((call) => call.method === 'play');
      return plays[plays.length - 1].args[0] as number;
    },
  };
}

const PEAKS_PER_SECOND = 10;
const WAVEFORM_DATA = WaveformData.create({
  version: 2,
  channels: 1,
  sample_rate: 48000,
  samples_per_pixel: 48000 / PEAKS_PER_SECOND,
  bits: 8,
  length: SECONDS * PEAKS_PER_SECOND,
  data: new Array(SECONDS * PEAKS_PER_SECOND * 2).fill(0),
});

function mountMediaElement(): Player {
  let time = 0;
  let start = 0;
  let isPlaying = false;
  const playout = {
    addTrack() {},
    getTrack: () => undefined,
    setOnPlaybackComplete() {},
    on(event: string, listener: () => void) {
      if (event === 'loadedmetadata') queueMicrotask(listener);
    },
    off() {},
    play(_when?: number, offset?: number) {
      start = time = offset ?? 0;
      isPlaying = true;
    },
    pause() {
      isPlaying = false;
    },
    stop() {},
    seekTo(seconds: number) {
      time = seconds;
      // A play that is moved is heard from there on.
      if (isPlaying) start = seconds;
    },
    setPlaybackRate() {},
    getCurrentTime: () => time,
    dispose() {},
  };
  render(
    <MediaElementProvider
      track={{ source: 'test.mp3', waveformData: WAVEFORM_DATA, name: 'Test' }}
      createPlayout={() => playout as unknown as MediaElementPlayout}
      annotationStore={ANNOTATIONS}
    >
      <Probe />
    </MediaElementProvider>
  );
  return {
    setTime: (seconds) => {
      time = seconds;
    },
    lastStart: () => start,
  };
}

// Manual animation frames: the test sees whether one is still requested.
let frames: Map<number, FrameRequestCallback>;
beforeEach(() => {
  frames = new Map();
  let nextId = 1;
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    frames.set(nextId, callback);
    return nextId++;
  });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => frames.delete(id));
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function runFrame() {
  const pending = [...frames.values()];
  frames.clear();
  await act(async () => pending.forEach((callback) => callback(0)));
}

describe.each([
  ['WebAudioProvider', mountWebAudio],
  ['MediaElementProvider', mountMediaElement],
])('%s: playback changed from a frame callback', (_name, mount) => {
  /** Plays from 2; at the first frame past 5 the callback runs `act` once. */
  async function playingWith(atMarker: () => void): Promise<Player> {
    const player = mount();
    await waitFor(() => expect(probe.canPlay).toBe(true));
    await act(async () => {});
    let reached = false;
    probe.refs.registerFrameCallback('marker', ({ time }) => {
      if (reached || time < 5) return;
      reached = true;
      atMarker();
    });
    await act(async () => {
      await probe.controls.play(2);
    });
    player.setTime(4);
    await runFrame();
    expect(probe.phase).toBe('playing');
    expect(frames.size).toBe(1);
    player.setTime(6);
    await runFrame();
    expect(reached).toBe(true);
    return player;
  }

  it('a pause ends the loop, and a seek after it is where Play starts', async () => {
    const player = await playingWith(() => probe.controls.pause());
    expect(probe.phase).toBe('paused');
    expect(probe.refs.currentTimeRef.current).toBe(6);
    expect(frames.size).toBe(0);

    act(() => probe.controls.seekTo(8));
    await runFrame();
    expect(probe.refs.currentTimeRef.current).toBe(8);
    await act(async () => {
      await probe.controls.play();
    });
    expect(player.lastStart()).toBe(8);
  });

  it('a stop ends the loop, with the cursor at the start and no annotation playing', async () => {
    await playingWith(() => probe.controls.stop());
    expect(probe.phase).toBe('stopped');
    expect(frames.size).toBe(0);
    expect(probe.refs.currentTimeRef.current).toBe(2);
    expect(probe.playingAnnotationId).toBeNull();
  });

  it('a play with an end is not ended by the time of the frame that started it', async () => {
    const player = await playingWith(() => void probe.controls.play(1, 2));
    expect(probe.phase).toBe('playing');
    expect(player.lastStart()).toBe(1);
    expect(frames.size).toBe(1);

    player.setTime(3);
    await runFrame();
    expect(probe.phase).toBe('stopped');
    expect(probe.refs.currentTimeRef.current).toBe(1);
  });

  it('a selection set there is played to its end, and not ended by the time of that frame', async () => {
    const player = await playingWith(() => probe.controls.setSelection(1, 2));
    expect(probe.phase).toBe('playing');
    expect(player.lastStart()).toBe(1);
    expect(frames.size).toBe(1);

    player.setTime(3);
    await runFrame();
    expect(probe.phase).toBe('stopped');
    expect(probe.refs.currentTimeRef.current).toBe(1);
  });

  it.each([
    ['pause', 'setSelection', 'paused', 1],
    ['stop', 'setSelection', 'stopped', 1],
    ['pause', 'seekTo', 'paused', 8],
    ['stop', 'seekTo', 'stopped', 8],
  ] as const)('a %s and then a %s there stays %s', async (end, move, phase, position) => {
    const player = await playingWith(() => {
      probe.controls[end]();
      if (move === 'seekTo') probe.controls.seekTo(8);
      else probe.controls.setSelection(1, 2);
    });
    expect(probe.phase).toBe(phase);
    expect(player.lastStart()).toBe(2); // the audio was not started again
    expect(frames.size).toBe(0);
    expect(probe.refs.currentTimeRef.current).toBe(position);
  });

  it('a pause, a play and a seek there goes on playing', async () => {
    const player = await playingWith(() => {
      probe.controls.pause();
      void probe.controls.play();
      probe.controls.seekTo(8);
    });
    expect(probe.phase).toBe('playing');
    expect(player.lastStart()).toBe(8);
    expect(frames.size).toBe(1);
  });

  it('a seek ends the frame: nothing is marked at the time before it', async () => {
    const player = await playingWith(() => probe.controls.seekTo(12));
    expect(probe.phase).toBe('playing');
    expect(player.lastStart()).toBe(12);
    expect(frames.size).toBe(1);
    // The frame's 6 is inside the annotation, 12 is not.
    expect(probe.playingAnnotationId).toBeNull();
  });
});
