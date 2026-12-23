// @vitest-environment jsdom
//
// Turning continuous play ON during playback reschedules the audio without an
// end, so it runs past the current annotation (#701). That stop/play must
// happen only for that transition. The effect behind it also re-runs when
// playback starts and when the animation loop is rebuilt (a duration change);
// with continuous play already on, those used to restart the audio too.
import './jsdom-polyfills'; // must be first
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, act, cleanup, waitFor } from '@testing-library/react';
import React from 'react';
import { TestProvider, testArrangement } from './helpers/arrangementProvider';
import {
  useEditorControls,
  useCurrentTime,
  useActiveAnnotation,
  usePlaybackControls,
  useTimeline,
  useAnnotationOptions,
  useIsPlaying,
  useEngineRefs,
} from '../contexts/providerContexts';
import type { ClipTrack, AudioClip, AnnotationData } from '@waveform-playlist/core';
import { createAnnotationStore } from '@waveform-playlist/core';
import type { PlayoutAdapter } from '@waveform-playlist/engine';

if (typeof globalThis.requestAnimationFrame === 'undefined') {
  globalThis.requestAnimationFrame = (cb: FrameRequestCallback) =>
    setTimeout(() => cb(performance.now()), 16) as unknown as number;
  globalThis.cancelAnimationFrame = (id: number) => clearTimeout(id);
}

const SAMPLE_RATE = 48000;

function makeTrack(id: string, seconds: number): ClipTrack {
  return {
    kind: 'audio',
    id,
    name: id,
    clips: [
      {
        id: id + '-clip',
        start: 0,
        duration: seconds,
        offset: 0,
      } as AudioClip,
    ],
    muted: false,
    soloed: false,
    volume: 1,
    pan: 0,
  } satisfies ClipTrack;
}

interface LoggingAdapter {
  adapter: PlayoutAdapter;
  /** `play(start,end)` and `stop` calls, in order. */
  log: string[];
  setNow(seconds: number): void;
}

function createLoggingAdapter(): LoggingAdapter {
  const log: string[] = [];
  let now = 0;
  const adapter = {
    audioContext: {
      currentTime: 0,
      sampleRate: SAMPLE_RATE,
      state: 'running',
      outputLatency: 0,
    } as unknown as AudioContext,
    ppqn: 960,
    async init() {},
    setTracks() {},
    addTrack() {},
    removeTrack() {},
    updateTrack() {},
    play(startTime: number, endTime?: number) {
      log.push('play(' + startTime + ',' + (endTime ?? '') + ')');
      now = startTime;
    },
    pause() {},
    stop() {
      log.push('stop');
    },
    seek(time: number) {
      now = time;
    },
    getCurrentTime: () => now,
    isPlaying: () => false,
    setMasterVolume() {},
    setTrackVolume() {},
    setTrackMute() {},
    setTrackSolo() {},
    setTrackPan() {},
    setLoop() {},
    dispose() {},
  } as unknown as PlayoutAdapter;
  return {
    adapter,
    log,
    setNow: (seconds) => {
      now = seconds;
    },
  };
}

interface Probe {
  isReady: boolean;
  isPlaying: boolean;
  currentTime: number;
  continuousPlay: boolean;
  activeAnnotationId: string | null;
  playingAnnotationId: string | null;
  duration: number;
  play: (startTime?: number, playDuration?: number) => Promise<void>;
  playAnnotation: (annotation: AnnotationData) => void;
  pause: () => void;
  seekTo: (time: number) => void;
  setCurrentTime: (time: number) => void;
  setContinuousPlay: (enabled: boolean) => void;
  setSelection: (start: number, end: number) => void;
  setRecordingActive: (active: boolean, trackId?: string | null) => void;
  stop: () => void;
  /** Where the provider counts the running audio from. */
  audioStart: () => number;
}
let probe: Probe;

const ProbeChild: React.FC = () => {
  const { isPlaying } = useIsPlaying();
  const { currentTime } = useCurrentTime();
  const { play, playAnnotation, pause, seekTo, setContinuousPlay, setSelection, stop } =
    usePlaybackControls();
  const { isReady, duration } = useTimeline();
  const { setCurrentTime, setRecordingActive } = useEditorControls();
  const { continuousPlay } = useAnnotationOptions();
  const { audioStartPositionRef } = useEngineRefs();
  const { activeAnnotationId, playingAnnotationId } = useActiveAnnotation();
  probe = {
    isReady,
    isPlaying,
    currentTime,
    continuousPlay,
    activeAnnotationId,
    playingAnnotationId,
    duration,
    play,
    playAnnotation,
    pause,
    seekTo,
    setCurrentTime,
    setContinuousPlay,
    setSelection,
    setRecordingActive,
    stop,
    audioStart: () => audioStartPositionRef.current,
  };
  return null;
};

const ANNOTATIONS: AnnotationData[] = [
  { id: 'a', start: 1, end: 2, lines: ['one'] },
  { id: 'b', start: 3, end: 4, lines: ['two'] },
];
const wait = (ms: number) =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });

async function mount(isContinuousPlay: boolean) {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  const logging = createLoggingAdapter();
  const createAdapter = () => logging.adapter;
  const annotationList = { isContinuousPlay };
  const annotationStore = createAnnotationStore(ANNOTATIONS);
  const arrangement = testArrangement([makeTrack('short', 10)]);
  const App: React.FC = () => (
    <TestProvider
      arrangement={arrangement}
      sampleRate={SAMPLE_RATE}
      createAdapter={createAdapter}
      annotationStore={annotationStore}
      annotationList={annotationList}
    >
      <ProbeChild />
    </TestProvider>
  );
  render(<App />);
  await waitFor(() => expect(probe.isReady).toBe(true));
  logging.log.length = 0;
  return {
    ...logging,
    annotationStore,
    /** Appends a longer track: duration 10 s -> 20 s, no engine rebuild. */
    async growDuration() {
      await act(async () => {
        arrangement.addTrack(makeTrack('long', 20));
      });
      await waitFor(() => expect(probe.duration).toBe(20));
      await wait(60);
    },
  };
}

/** Mounts with an engine that `rebuild()` replaces; `release()` lets the next one be built. */
async function mountRebuildable() {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  const first = createLoggingAdapter();
  const next = createLoggingAdapter();
  let open = () => {};
  const gate = new Promise<void>((resolve) => (open = resolve));
  const createFirst = () => first.adapter;
  const createNext = async () => {
    await gate;
    return next.adapter;
  };
  const annotationStore = createAnnotationStore(ANNOTATIONS);
  const arrangement = testArrangement([makeTrack('short', 10)]);
  const annotationList = { isContinuousPlay: false };
  const App: React.FC<{ createAdapter: () => PlayoutAdapter | Promise<PlayoutAdapter> }> = ({
    createAdapter,
  }) => (
    <TestProvider
      arrangement={arrangement}
      sampleRate={SAMPLE_RATE}
      createAdapter={createAdapter}
      annotationStore={annotationStore}
      annotationList={annotationList}
    >
      <ProbeChild />
    </TestProvider>
  );
  const view = render(<App createAdapter={createFirst} />);
  await waitFor(() => expect(probe.isReady).toBe(true));
  return {
    first,
    next,
    rebuild: () => act(async () => view.rerender(<App createAdapter={createNext} />)),
    release: () => act(async () => open()),
  };
}

afterEach(async () => {
  await act(async () => {
    cleanup();
  });
  vi.restoreAllMocks();
});

describe('continuous play and audio rescheduling', () => {
  it('starting playback with continuous play on starts the audio once', async () => {
    const { log } = await mount(true);
    await act(async () => {
      await probe.play(0);
    });
    await wait(60);
    expect(probe.isPlaying).toBe(true);
    // play() itself stops any previous playout, then plays.
    expect(log).toEqual(['stop', 'play(0,)']);
  });

  it('a duration change during playback does not restart the audio', async () => {
    const { log, setNow, growDuration } = await mount(true);
    await act(async () => {
      await probe.play(0);
    });
    await wait(60);
    setNow(3);
    await wait(40);
    log.length = 0;

    await growDuration();
    expect(probe.isPlaying).toBe(true);
    expect(log).toEqual([]);
  });

  it('turning continuous play on during playback reschedules once, without an end', async () => {
    const { log, setNow } = await mount(false);
    await act(async () => {
      probe.playAnnotation(ANNOTATIONS[0]); // 1 s -> 2 s
    });
    await wait(60);
    expect(log).toEqual(['stop', 'play(1,2)']);
    setNow(1.5);
    await wait(40); // let a frame read the new time
    // The loop has seen a frame inside the annotation.
    await waitFor(() => expect(probe.playingAnnotationId).toBe('a'));
    log.length = 0;

    await act(async () => {
      probe.setContinuousPlay(true);
    });
    await wait(60);
    expect(probe.continuousPlay).toBe(true);
    expect(probe.isPlaying).toBe(true);
    expect(log).toEqual(['stop', 'play(1.5,)']);

    // ...and playback really does run past the annotation's end (2 s): a frame
    // at 2.5 s clears the playing annotation and does not stop. The clicked
    // annotation stays selected.
    log.length = 0;
    setNow(2.5);
    await waitFor(() => expect(probe.playingAnnotationId).toBeNull());
    expect(probe.activeAnnotationId).toBe('a');
    expect(probe.isPlaying).toBe(true);
    expect(log).toEqual([]);
  });

  it('turning continuous play on while the first play waits for the audio context drops its end', async () => {
    const { adapter, log, setNow } = await mount(false);
    let resume = () => {};
    adapter.init = () => new Promise<void>((resolve) => (resume = resolve));
    await act(async () => {
      probe.playAnnotation(ANNOTATIONS[0]); // 1 s -> 2 s
    });
    await act(async () => {
      probe.setContinuousPlay(true);
    });
    expect(log).toEqual(['stop']);

    await act(async () => {
      resume();
    });
    await wait(60);

    expect(log).toEqual(['stop', 'play(1,)']);
    setNow(1.5);
    await wait(40);
    // It is a plain play from here: switched off again, a resume has no end.
    await act(async () => {
      probe.pause();
      probe.setContinuousPlay(false);
    });
    await act(async () => {
      await probe.play();
    });
    expect(log[log.length - 1]).toBe('play(1.5,)');
    setNow(2.5);
    await wait(40);
    expect(probe.isPlaying).toBe(true);
  });

  it('an annotation whose range is the selection keeps its end, switched on while it waits', async () => {
    const { adapter, log } = await mount(false);
    let resume = () => {};
    adapter.init = () => new Promise<void>((resolve) => (resume = resolve));
    await act(async () => {
      probe.setSelection(1, 2);
    });
    log.length = 0;
    await act(async () => {
      probe.playAnnotation(ANNOTATIONS[0]);
    });
    await act(async () => {
      probe.setContinuousPlay(true);
    });
    await act(async () => {
      resume();
    });
    await wait(60);

    expect(log).toEqual(['stop', 'play(1,2)']);
  });

  it('an annotation whose range is the selection keeps its end, switched on while it plays', async () => {
    const { log, setNow } = await mount(false);
    await act(async () => {
      probe.setSelection(1, 2);
    });
    await act(async () => {
      probe.playAnnotation(ANNOTATIONS[0]);
    });
    await wait(60);
    setNow(1.5);
    await wait(40);
    expect(probe.isPlaying).toBe(true);
    log.length = 0;

    await act(async () => {
      probe.setContinuousPlay(true);
    });
    await wait(60);
    expect(log).toEqual([]);
  });

  it('switched on while a play of an annotation waits for a new engine: no end', async () => {
    const { next, rebuild, release } = await mountRebuildable();
    await rebuild();
    await act(async () => {
      probe.playAnnotation(ANNOTATIONS[0]);
    });
    await act(async () => {
      probe.setContinuousPlay(true);
    });
    await release();
    await waitFor(() => expect(next.log).toContain('play(1,)'));

    next.setNow(2.5);
    await wait(60);
    expect(probe.isPlaying).toBe(true);
  });

  it('switched on while a play of an annotation interrupted by a new engine waits: no end', async () => {
    const { first, next, rebuild, release } = await mountRebuildable();
    await act(async () => {
      probe.playAnnotation(ANNOTATIONS[0]);
    });
    await wait(60);
    first.setNow(1.5);
    await wait(40);
    await rebuild();
    await act(async () => {
      probe.setContinuousPlay(true);
    });
    await release();

    await waitFor(() => expect(next.log).toContain('play(1.5,)'));
    expect(next.log).not.toContain('play(1.5,2)');
  });

  it('turning continuous play on while a play(start, duration) waits keeps its end', async () => {
    const { adapter, log } = await mount(false);
    let resume = () => {};
    adapter.init = () => new Promise<void>((resolve) => (resume = resolve));
    await act(async () => {
      void probe.play(1, 1);
    });
    await act(async () => {
      probe.setContinuousPlay(true);
    });
    await act(async () => {
      resume();
    });
    await wait(60);

    expect(log).toEqual(['stop', 'play(1,2)']);
  });

  it.each([
    ['a range is played to its end', 3, 5, 'play(3,5)'],
    ['a collapsed one is played on from', 4, 4, 'play(4,)'],
  ])(
    'a new selection while the first play waits: %s (#1270)',
    async (_name, start, end, played) => {
      const { adapter, log, setNow } = await mount(false);
      let resume = () => {};
      adapter.init = () => new Promise<void>((resolve) => (resume = resolve));
      await act(async () => {
        void probe.play(1, 1);
      });
      await act(async () => {
        probe.setSelection(start, end);
      });
      await act(async () => {
        resume();
      });
      await wait(60);

      expect(log.filter((call) => call.startsWith('play'))).toEqual([played]);
      expect(probe.audioStart()).toBe(start);
      setNow(4.5);
      await wait(40);
      expect(probe.isPlaying).toBe(true);
      await act(async () => {
        probe.stop();
      });
      expect(probe.currentTime).toBe(start);
    }
  );

  it('a new selection after a Stop of the waiting play starts nothing (#1270)', async () => {
    const { adapter, log } = await mount(false);
    let resume = () => {};
    adapter.init = () => new Promise<void>((resolve) => (resume = resolve));
    await act(async () => {
      void probe.play(1, 1);
    });
    await act(async () => {
      probe.stop();
    });
    await act(async () => {
      probe.setSelection(3, 5);
    });
    await act(async () => {
      resume();
    });
    await wait(60);

    expect(log.filter((call) => call.startsWith('play'))).toEqual([]);
    expect(probe.isPlaying).toBe(false);
    expect(probe.currentTime).toBe(3);
  });

  it('a reschedule that fails stops playback and nothing is left shown as playing', async () => {
    const { adapter, setNow } = await mount(false);
    await act(async () => {
      probe.playAnnotation(ANNOTATIONS[0]);
    });
    await wait(60);
    setNow(1.5);
    await wait(40); // let a frame read the new time
    await waitFor(() => expect(probe.playingAnnotationId).toBe('a'));
    adapter.play = () => {
      throw new Error('no audio');
    };

    await act(async () => {
      probe.setContinuousPlay(true);
    });
    await wait(60);

    expect(probe.isPlaying).toBe(false);
    expect(probe.playingAnnotationId).toBeNull();
    expect(probe.activeAnnotationId).toBe('a');
    // Ends as a refused play: the cursor where it would have restarted (#870).
    expect(probe.currentTime).toBe(1.5);
    // A Stop pressed now leaves it there, as in `<daw-editor>`.
    await act(async () => {
      probe.stop();
    });
    expect(probe.currentTime).toBe(1.5);
  });

  it('a reschedule whose engine stop throws ends as a refused play (#870)', async () => {
    const { adapter, setNow } = await mount(false);
    await act(async () => {
      probe.playAnnotation(ANNOTATIONS[0]);
    });
    await wait(60);
    setNow(1.5);
    await wait(40); // let a frame read the new time
    await waitFor(() => expect(probe.playingAnnotationId).toBe('a'));
    const stop = adapter.stop;
    adapter.stop = () => {
      adapter.stop = stop;
      throw new Error('stop refused');
    };
    const play = vi.spyOn(adapter, 'play');

    await act(async () => {
      probe.setContinuousPlay(true);
    });
    await wait(60);

    expect(probe.isPlaying).toBe(false);
    expect(probe.playingAnnotationId).toBeNull();
    expect(probe.currentTime).toBe(1.5);
    expect(play).not.toHaveBeenCalled();
  });

  it('a play(start, duration) that happens to end where an annotation ends keeps its end (#1080)', async () => {
    // Only a play OF an annotation (`playAnnotation`) loses its end to
    // continuous play. Before #1080 the loop made the annotation under the
    // playhead the active one, and this play lost its end too.
    const { log, setNow } = await mount(false);
    await act(async () => {
      await probe.play(1, 1);
    });
    await wait(60);
    setNow(1.5);
    await wait(40); // let a frame read the new time
    await waitFor(() => expect(probe.playingAnnotationId).toBe('a'));
    expect(probe.activeAnnotationId).toBeNull();
    log.length = 0;

    await act(async () => {
      probe.setContinuousPlay(true);
    });
    await wait(60);
    expect(log).toEqual([]);
  });

  it('a plain play is left alone', async () => {
    const { log, setNow } = await mount(false);
    await act(async () => {
      await probe.play(1);
    });
    await wait(60);
    setNow(1.5);
    await wait(40);
    log.length = 0;

    await act(async () => {
      probe.setContinuousPlay(true);
    });
    await wait(60);
    expect(log).toEqual([]);
    expect(probe.isPlaying).toBe(true);
  });

  it('a bounded play over an annotation that is not its end keeps its own end', async () => {
    // play(1.2, 0.5) with no selection highlighted: 1.2 s -> 1.7 s, inside
    // annotation "a" (1 s -> 2 s), which is therefore the playing annotation.
    const { log, setNow } = await mount(false);
    await act(async () => {
      await probe.play(1.2, 0.5);
    });
    await wait(60);
    setNow(1.4);
    await wait(40);
    await waitFor(() => expect(probe.playingAnnotationId).toBe('a'));
    log.length = 0;

    await act(async () => {
      probe.setContinuousPlay(true);
    });
    await wait(60);
    expect(log).toEqual([]);

    setNow(1.8);
    await waitFor(() => expect(probe.isPlaying).toBe(false));
  });

  it('a bounded play that is not on an annotation keeps its end', async () => {
    // e.g. playing a selection, 4 s -> 6 s, away from the annotation.
    const { log, setNow } = await mount(false);
    await act(async () => {
      await probe.play(4, 2);
    });
    await wait(60);
    setNow(5);
    await wait(40);
    expect(probe.playingAnnotationId).toBeNull();
    log.length = 0;

    await act(async () => {
      probe.setContinuousPlay(true);
    });
    await wait(60);
    expect(log).toEqual([]);

    setNow(6.5);
    await waitFor(() => expect(probe.isPlaying).toBe(false));
  });

  it('turning continuous play off during playback leaves the audio alone', async () => {
    const { log, setNow } = await mount(true);
    await act(async () => {
      await probe.play(0);
    });
    await wait(60);
    setNow(3);
    await wait(40);
    log.length = 0;

    await act(async () => {
      probe.setContinuousPlay(false);
    });
    await wait(60);
    expect(probe.isPlaying).toBe(true);
    expect(log).toEqual([]);
  });

  it('turning it on while stopped, then playing, starts the audio once', async () => {
    const { log } = await mount(false);
    await act(async () => {
      probe.setContinuousPlay(true);
    });
    await wait(30);
    expect(log).toEqual([]);
    await act(async () => {
      await probe.play(0);
    });
    await wait(60);
    expect(log).toEqual(['stop', 'play(0,)']);
  });

  describe('while the selection is playing, continuous play has no effect', () => {
    /** Highlights 1.5 s -> 4 s and plays it, as the Play button does. */
    async function playSelection(continuous: boolean) {
      const mounted = await mount(continuous);
      await act(async () => {
        probe.setSelection(1.5, 4);
      });
      await wait(30);
      mounted.log.length = 0;
      await act(async () => {
        await probe.play(1.5, 2.5);
      });
      await wait(60);
      expect(mounted.log).toEqual(['stop', 'play(1.5,4)']);
      mounted.log.length = 0;
      return mounted;
    }

    it.each([false, true])(
      'the selection plays to its end across an annotation boundary (continuous play %s)',
      async (continuous) => {
        // Annotation "a" ends at 2 s, inside the selection. With continuous play
        // off, playback used to be cut there.
        const { setNow } = await playSelection(continuous);
        for (const time of [1.9, 2.1, 3.9]) {
          setNow(time);
          await wait(60);
          expect(probe.isPlaying).toBe(true);
        }
        setNow(4.1);
        await waitFor(() => expect(probe.isPlaying).toBe(false));
      }
    );

    it.each([false, true])(
      'switching the toggle midway (from %s) does not touch the audio or the end',
      async (continuous) => {
        const { log, setNow } = await playSelection(continuous);
        setNow(1.8);
        await wait(40);

        await act(async () => {
          probe.setContinuousPlay(!continuous);
        });
        await wait(60);
        expect(log).toEqual([]);

        setNow(2.5); // past annotation "a"
        await wait(60);
        expect(probe.isPlaying).toBe(true);
        setNow(4.1);
        await waitFor(() => expect(probe.isPlaying).toBe(false));
      }
    );

    it('the playing annotation still follows the playhead, and nothing is selected', async () => {
      const { setNow } = await playSelection(false);
      setNow(1.8);
      await waitFor(() => expect(probe.playingAnnotationId).toBe('a'));
      setNow(2.5); // gap between annotations
      await waitFor(() => expect(probe.playingAnnotationId).toBeNull());
      setNow(3.2);
      await waitFor(() => expect(probe.playingAnnotationId).toBe('b'));
      expect(probe.activeAnnotationId).toBeNull();
    });
  });

  describe('an annotation played while a selection is highlighted elsewhere', () => {
    /** Selection 5 s -> 6 s stays highlighted; annotation "a" (1 s -> 2 s) is played. */
    async function playAnnotationA(continuous: boolean) {
      const mounted = await mount(continuous);
      await act(async () => {
        probe.setSelection(5, 6);
      });
      await wait(30);
      mounted.log.length = 0;
      await act(async () => {
        // What a click on the annotation does: bounded only when continuous play is off.
        probe.playAnnotation(ANNOTATIONS[0]);
      });
      await wait(60);
      mounted.setNow(1.5);
      await wait(40);
      await waitFor(() => expect(probe.playingAnnotationId).toBe('a'));
      expect(probe.activeAnnotationId).toBe('a');
      return mounted;
    }

    it('continuous play off: stops at the annotation end, and it stays selected', async () => {
      const { setNow } = await playAnnotationA(false);
      setNow(2.05);
      await waitFor(() => expect(probe.isPlaying).toBe(false));
      expect(probe.activeAnnotationId).toBe('a');
      expect(probe.playingAnnotationId).toBeNull();
    });

    it('continuous play on: plays on past the annotation', async () => {
      const { setNow } = await playAnnotationA(true);
      setNow(2.5);
      await waitFor(() => expect(probe.playingAnnotationId).toBeNull());
      expect(probe.activeAnnotationId).toBe('a');
      expect(probe.isPlaying).toBe(true);
    });

    it('ticking continuous play midway extends it, selection or not', async () => {
      const { log, setNow } = await playAnnotationA(false);
      log.length = 0;
      await act(async () => {
        probe.setContinuousPlay(true);
      });
      await wait(60);
      expect(log).toEqual(['stop', 'play(1.5,)']);

      setNow(2.5);
      await waitFor(() => expect(probe.playingAnnotationId).toBeNull());
      expect(probe.isPlaying).toBe(true);
    });
  });

  describe('resuming inside the selection', () => {
    it('a play from inside the selection to its end is still selection playback', async () => {
      // What Space and the Play button do after a pause part-way through:
      // selection 1.5 s -> 4 s, resumed at 1.8 s. Annotation "a" ends at 2 s
      // and must not cut it, continuous play being off.
      const { log, setNow } = await mount(false);
      await act(async () => {
        probe.setSelection(1.5, 4);
      });
      await wait(30);
      log.length = 0;
      await act(async () => {
        await probe.play(1.8, 2.2);
      });
      await wait(60);
      expect(log).toEqual(['stop', 'play(1.8,4)']);
      for (const time of [1.9, 2.1, 3.9]) {
        setNow(time);
        await wait(60);
        expect(probe.isPlaying).toBe(true);
      }
      setNow(4.1);
      await waitFor(() => expect(probe.isPlaying).toBe(false));
    });
  });

  describe('where playback leaves the cursor and the highlight', () => {
    it('an annotation played with continuous play off returns the cursor to its start', async () => {
      const { setNow } = await mount(false);
      await act(async () => {
        probe.playAnnotation(ANNOTATIONS[0]); // 1 s -> 2 s
      });
      await wait(60);
      setNow(1.5);
      await waitFor(() => expect(probe.playingAnnotationId).toBe('a'));

      setNow(2.05);
      await waitFor(() => expect(probe.isPlaying).toBe(false));
      // Ready to play the same annotation again.
      expect(probe.currentTime).toBe(1);
    });

    it('the selection finishing returns the cursor to the selection start', async () => {
      const { setNow } = await mount(false);
      await act(async () => {
        probe.setSelection(1.5, 3);
      });
      await wait(30);
      await act(async () => {
        await probe.play(1.5, 1.5);
      });
      await wait(60);
      setNow(3.05);
      await waitFor(() => expect(probe.isPlaying).toBe(false));
      expect(probe.currentTime).toBe(1.5);
    });

    it('Stop pressed while stopped leaves a cursor placed since the last play where it is', async () => {
      const { setNow } = await mount(false);
      await act(async () => {
        probe.setSelection(1.5, 3);
      });
      await wait(30);
      await act(async () => {
        await probe.play(1.5, 1.5);
      });
      await wait(60);
      setNow(3.05);
      await waitFor(() => expect(probe.isPlaying).toBe(false));

      await act(async () => {
        probe.setSelection(7, 7); // click elsewhere while stopped
      });
      await wait(30);
      expect(probe.currentTime).toBe(7);
      await act(async () => {
        probe.stop(); // e.g. Escape
      });
      await wait(30);
      expect(probe.currentTime).toBe(7);
    });

    it('selection playback ending where an annotation starts does not highlight it', async () => {
      // Selection 1.5 s -> 3 s; annotation "b" starts at 3 s.
      const { setNow } = await mount(false);
      await act(async () => {
        probe.setSelection(1.5, 3);
      });
      await wait(30);
      await act(async () => {
        await probe.play(1.5, 1.5);
      });
      await wait(60);
      setNow(2.5); // gap between "a" and "b"
      await waitFor(() => expect(probe.playingAnnotationId).toBeNull());

      setNow(3.05); // the stopping frame, already inside "b"
      await waitFor(() => expect(probe.isPlaying).toBe(false));
      expect(probe.playingAnnotationId).toBeNull();
    });
  });

  describe('changing the selection during playback', () => {
    it('moving the cursor past the old end keeps playing from there', async () => {
      const { log, setNow } = await mount(false);
      await act(async () => {
        probe.setSelection(5, 6);
      });
      await wait(30);
      await act(async () => {
        await probe.play(5, 1);
      });
      await wait(60);
      setNow(5.5);
      await wait(40);
      log.length = 0;

      await act(async () => {
        probe.setSelection(8, 8); // a click further along the timeline
      });
      await wait(60);
      expect(log).toEqual(['stop', 'play(8,)']);
      setNow(8.3);
      await wait(60);
      expect(probe.isPlaying).toBe(true);
    });

    it('moving the cursor away from a playing annotation keeps playing from there', async () => {
      // Continuous play off, annotation "a" (1 s -> 2 s) clicked and playing.
      const { log, setNow } = await mount(false);
      await act(async () => {
        probe.playAnnotation(ANNOTATIONS[0]);
      });
      await wait(60);
      setNow(1.5);
      await wait(40);
      await waitFor(() => expect(probe.playingAnnotationId).toBe('a'));
      log.length = 0;

      await act(async () => {
        probe.setSelection(8, 8);
      });
      await wait(60);
      expect(log).toEqual(['stop', 'play(8,)']);
      // The annotation left behind must not stop playback, nor pull the cursor back.
      setNow(8.3);
      await wait(80);
      expect(probe.isPlaying).toBe(true);
      expect(probe.playingAnnotationId).toBeNull();
      // It stays selected: the selection is not part of a play (#1080).
      expect(probe.activeAnnotationId).toBe('a');
    });

    it('moving the cursor away from a selection playing over an annotation keeps playing', async () => {
      const { setNow } = await mount(false);
      await act(async () => {
        probe.setSelection(1.5, 4);
      });
      await wait(30);
      await act(async () => {
        await probe.play(1.5, 2.5);
      });
      await wait(60);
      setNow(1.8);
      await wait(40);
      await waitFor(() => expect(probe.playingAnnotationId).toBe('a'));

      await act(async () => {
        probe.setSelection(8, 8);
      });
      await wait(60);
      setNow(8.3);
      await wait(80);
      expect(probe.isPlaying).toBe(true);
    });

    it('a new selection made during playback plays from its start to its end', async () => {
      // Something else is playing (annotation "a"); a range is then selected,
      // for example by typing new selection times.
      const { log, setNow } = await mount(false);
      await act(async () => {
        await probe.play(1, 1);
      });
      await wait(60);
      setNow(1.5);
      await wait(40);
      log.length = 0;

      await act(async () => {
        probe.setSelection(1.6, 3.5);
      });
      await wait(60);
      expect(log).toEqual(['stop', 'play(1.6,3.5)']);
      // It is selection playback: not cut at the end of annotation "a" (2 s)
      // although continuous play is off...
      for (const time of [1.9, 2.1, 3.4]) {
        setNow(time);
        await wait(60);
        expect(probe.isPlaying).toBe(true);
      }
      // ...and it stops at the new selection's end.
      setNow(3.55);
      await waitFor(() => expect(probe.isPlaying).toBe(false));
    });

    it('ends selection playback: a plain play follows, which no annotation cuts (#1080)', async () => {
      // Playing selection 1.5 s -> 4 s, then the cursor is moved to 1.2 s.
      const { setNow } = await mount(false);
      await act(async () => {
        probe.setSelection(1.5, 4);
      });
      await wait(30);
      await act(async () => {
        await probe.play(1.5, 2.5);
      });
      await wait(60);
      setNow(1.8);
      await wait(40);

      await act(async () => {
        probe.setSelection(1.2, 1.2);
      });
      await wait(60);
      setNow(1.6);
      await waitFor(() => expect(probe.playingAnnotationId).toBe('a'));
      expect(probe.isPlaying).toBe(true);
      // No longer the selection playing. Continuous play is off, and it is
      // about a play OF an annotation: this one runs past the end of "a".
      setNow(2.5);
      await waitFor(() => expect(probe.playingAnnotationId).toBeNull());
      expect(probe.isPlaying).toBe(true);
    });
  });
});

describe('a play of an annotation, the cases a review found untested (#1080)', () => {
  async function playingInA(isContinuousPlay = false) {
    const mounted = await mount(isContinuousPlay);
    await act(async () => {
      probe.playAnnotation(ANNOTATIONS[0]); // 1 s -> 2 s
    });
    await wait(60);
    mounted.setNow(1.5);
    await wait(40); // let a frame read the new time
    await waitFor(() => expect(probe.playingAnnotationId).toBe('a'));
    mounted.log.length = 0;
    return mounted;
  }
  async function pausedInA() {
    const mounted = await playingInA();
    await act(async () => {
      probe.pause();
    });
    mounted.log.length = 0;
    return mounted;
  }

  it('paused, then Play: it carries on to the annotation end and the cursor returns to its start', async () => {
    const { log, setNow } = await pausedInA();
    await act(async () => {
      await probe.play();
    });
    await wait(60);
    expect(log).toEqual(['stop', 'play(1.5,2)']);

    setNow(2.1);
    await waitFor(() => expect(probe.isPlaying).toBe(false));
    expect(probe.currentTime).toBe(1);
    expect(probe.activeAnnotationId).toBe('a');
    expect(probe.playingAnnotationId).toBeNull();
  });

  it.each([
    ['a seek', () => probe.seekTo(1.6), 'play(1.6,)'],
    ['a cursor move', () => probe.setSelection(1.6, 1.6), 'play(1.6,)'],
    ['setCurrentTime', () => probe.setCurrentTime(1.7), 'play(1.7,)'],
    ['a Stop', () => probe.stop(), 'play(1,)'],
    ['continuous play switched on', () => probe.setContinuousPlay(true), 'play(1.5,)'],
  ])('paused, then %s: the next Play is plain', async (_name, between, expected) => {
    const { log } = await pausedInA();
    await act(async () => between());
    log.length = 0;
    await act(async () => {
      await probe.play();
    });
    await wait(60);
    expect(log[log.length - 1]).toBe(expected);
  });

  it.each([
    ['from another position', () => probe.play(1.6), 'play(1.6,)'],
    ['with a duration', () => probe.play(undefined, 0.2), 'play(1.5,1.7)'],
  ])('paused, then a play %s: a plain play', async (_name, start, expected) => {
    const { log } = await pausedInA();
    await act(async () => {
      await start();
    });
    await wait(60);
    expect(log[log.length - 1]).toBe(expected);
  });

  it('paused, then a take starts and its overdub plays from the cursor: a plain play (maintainer, #1082)', async () => {
    const { log } = await pausedInA();
    // What a recording start does: the take's track first, then the overdub.
    await act(async () => probe.setRecordingActive(true, 'short'));
    await act(async () => {
      await probe.play(probe.currentTime);
    });
    await wait(60);
    expect(log[log.length - 1]).toBe('play(1.5,)');
  });

  it('paused while a take records, then the recording resumes its playback: a plain play (maintainer, #1082)', async () => {
    const { log } = await playingInA();
    await act(async () => probe.setRecordingActive(true, 'short'));
    // The take pauses, and its playback with it.
    await act(async () => probe.pause());
    log.length = 0;
    await act(async () => {
      await probe.play(probe.currentTime);
    });
    await wait(60);
    expect(log[log.length - 1]).toBe('play(1.5,)');
    // The take ended: a later pause and Play are plain too, the play of the
    // annotation having ended with the plain play.
    await act(async () => probe.setRecordingActive(false));
    await act(async () => probe.pause());
    log.length = 0;
    await act(async () => {
      await probe.play();
    });
    await wait(60);
    expect(log[log.length - 1]).toMatch(/^play\(1\.5\d*,\)$/);
  });

  it('paused, a cursor move, then a pause: the pause does not bring the play of the annotation back', async () => {
    const { log } = await pausedInA();
    await act(async () => probe.setSelection(1.6, 1.6));
    await act(async () => {
      probe.pause();
    });
    await act(async () => {
      await probe.play();
    });
    await wait(60);
    // A play with no end. (Where it starts is #1086: a pause while not
    // playing moves the cursor.)
    expect(log[log.length - 1]).toMatch(/^play\([\d.]+,\)$/);
  });

  it('paused, then a second pause, then Play: it still carries on', async () => {
    const { log } = await pausedInA();
    await act(async () => {
      probe.pause();
    });
    log.length = 0;
    await act(async () => {
      await probe.play();
    });
    await wait(60);
    expect(log[log.length - 1]).toBe('play(1.5,2)');
  });

  it('paused, then a play from the cursor, which is what the Play button and Space call: it carries on', async () => {
    const { log } = await pausedInA();
    await act(async () => {
      await probe.play(probe.currentTime);
    });
    await wait(60);
    expect(log[log.length - 1]).toBe('play(1.5,2)');
  });

  it.each([
    [
      'moved to after the cursor',
      (list: readonly AnnotationData[]) =>
        list.map((a) => (a.id === 'a' ? { ...a, start: 2.2, end: 2.8 } : a)),
    ],
    [
      'moved to before the cursor',
      (list: readonly AnnotationData[]) =>
        list.map((a) => (a.id === 'a' ? { ...a, start: 0.5, end: 1.5 } : a)),
    ],
    ['removed', (list: readonly AnnotationData[]) => list.filter((a) => a.id !== 'a')],
  ])('paused, the annotation %s, then Play: a plain play', async (_name, change) => {
    const { log, annotationStore } = await pausedInA();
    await act(async () => {
      annotationStore.update(change);
    });
    await act(async () => {
      await probe.play();
    });
    await wait(60);
    expect(log[log.length - 1]).toBe('play(1.5,)');
  });

  it('a selection that ends where the annotation ends does not take over the resumed play', async () => {
    const mounted = await mount(false);
    await act(async () => {
      probe.setSelection(1.2, 2);
    });
    await act(async () => {
      probe.playAnnotation(ANNOTATIONS[0]);
    });
    await wait(60);
    mounted.setNow(1.5);
    await wait(40);
    await act(async () => {
      probe.pause();
    });
    await act(async () => {
      await probe.play();
    });
    await wait(60);
    mounted.setNow(2.1);
    await waitFor(() => expect(probe.isPlaying).toBe(false));
    // The annotation's start, not the selection's.
    expect(probe.currentTime).toBe(1);
  });

  it('a seek during it drops its end', async () => {
    const { log, setNow } = await playingInA();
    await act(async () => {
      probe.seekTo(1.2);
    });
    await wait(60);
    expect(log[log.length - 1]).toBe('play(1.2,)');
    setNow(2.5);
    await wait(60);
    expect(probe.isPlaying).toBe(true);
  });

  it.each([
    [
      'moved',
      (list: readonly AnnotationData[]) => list.map((a) => (a.id === 'a' ? { ...a, end: 2.3 } : a)),
    ],
    ['removed', (list: readonly AnnotationData[]) => list.filter((a) => a.id !== 'a')],
  ])(
    'continuous play switched on drops the end also when the annotation was %s since',
    async (_name, change) => {
      const { log, annotationStore } = await playingInA();
      await act(async () => {
        annotationStore.update(change);
      });
      log.length = 0; // an end that moved has restarted the audio (#1295)
      await act(async () => {
        probe.setContinuousPlay(true);
      });
      await wait(60);
      expect(log).toEqual(['stop', 'play(1.5,)']);
    }
  );

  it('continuous play on, a frame, then off: the end does not come back', async () => {
    const { setNow } = await playingInA();
    await act(async () => {
      probe.setContinuousPlay(true);
    });
    await wait(60);
    await act(async () => {
      probe.setContinuousPlay(false);
    });
    setNow(2.5);
    await wait(60);
    expect(probe.isPlaying).toBe(true);
  });

  it('started with continuous play on, then switched off: it has no end', async () => {
    const { setNow } = await playingInA(true);
    await act(async () => {
      probe.setContinuousPlay(false);
    });
    setNow(2.5);
    await wait(60);
    expect(probe.isPlaying).toBe(true);
  });

  it('a restart that throws leaves nothing shown as playing', async () => {
    const { adapter } = await playingInA();
    adapter.play = () => {
      throw new Error('no audio');
    };
    await act(async () => {
      probe.seekTo(1.2);
    });
    await wait(60);
    expect(probe.isPlaying).toBe(false);
    expect(probe.playingAnnotationId).toBeNull();
  });

  it('playback rolls past the end of the audio inside an annotation, which keeps playing (#851)', async () => {
    const { setNow, annotationStore } = await mount(true);
    await act(async () => {
      annotationStore.update((list) => [...list, { id: 'z', start: 9, end: 11, lines: ['end'] }]);
    });
    await act(async () => {
      await probe.play(9.5);
    });
    await wait(60);
    setNow(9.8);
    await wait(40);
    await waitFor(() => expect(probe.playingAnnotationId).toBe('z'));

    // The audio ends at 10 s; the timeline does not.
    setNow(10.1);
    await wait(60);
    expect(probe.isPlaying).toBe(true);
    expect(probe.playingAnnotationId).toBe('z');
  });
});
