// @vitest-environment jsdom
//
// Play pressed while the engine is being rebuilt (#675).
//
// A rebuild (a new `createAdapter` function or other zoom levels; a track
// edit builds nothing) disposes the old engine, then creates the new
// adapter asynchronously. In that window the provider used to
// keep pointing at the DISPOSED engine: play() ran against it (a silent
// no-op on the Tone adapter), set isPlaying=true, and nothing ever started
// the new engine — "playing" UI, no audio, frozen time display.
//
// The provider is mounted with fake adapters (`makeAdapter`, behind a
// `createAdapter` function per engine), one per engine build, that record what reaches them and whether they were
// already disposed at the time.
import './jsdom-polyfills'; // must be first — sets globals the import graph needs
import { describe, it, expect, beforeEach, afterEach, vi, type Mock } from 'vitest';
import { render, act, waitFor, cleanup } from '@testing-library/react';
import React from 'react';
import { TestProvider, testArrangement } from './helpers/arrangementProvider';
import {
  usePlaybackControls,
  useTimeline,
  useIsPlaying,
  useActiveAnnotation,
  useCurrentTime,
} from '../contexts/providerContexts';
import { createAnnotationStore } from '@waveform-playlist/core';
import type { ClipTrack, AudioClip } from '@waveform-playlist/core';
import type { Arrangement, PlayoutAdapter } from '@waveform-playlist/engine';

if (typeof globalThis.requestAnimationFrame === 'undefined') {
  globalThis.requestAnimationFrame = (cb: FrameRequestCallback) =>
    setTimeout(() => cb(performance.now()), 16) as unknown as number;
  globalThis.cancelAnimationFrame = (id: number) => clearTimeout(id);
}

const SAMPLE_RATE = 48000;

function makeClip(startSeconds: number, durationSeconds: number, id: string): AudioClip {
  return {
    id,
    start: Math.floor(startSeconds * SAMPLE_RATE) / SAMPLE_RATE,
    duration: Math.floor(durationSeconds * SAMPLE_RATE) / SAMPLE_RATE,
    offset: 0,
  } as AudioClip;
}

function makeTrack(id: string, clips: AudioClip[]): ClipTrack {
  return {
    kind: 'audio',
    id,
    name: id,
    clips,
    muted: false,
    soloed: false,
    volume: 1,
    pan: 0,
  } satisfies ClipTrack;
}

interface FakeAdapter extends PlayoutAdapter {
  disposed: boolean;
  /** Every play() that reached this adapter. */
  playCalls: Array<{ startTime: number; endTime: number | undefined; afterDispose: boolean }>;
  /** When set, init() waits for this promise (to hold play() mid-init). */
  initGate: Promise<void> | null;
}

function createFakeAdapter(): FakeAdapter {
  let now = 0;
  const adapter: FakeAdapter = {
    disposed: false,
    playCalls: [],
    initGate: null,
    audioContext: {
      currentTime: 0,
      sampleRate: SAMPLE_RATE,
      state: 'running',
      outputLatency: 0,
    } as unknown as AudioContext,
    async init() {
      if (adapter.initGate) await adapter.initGate;
    },
    setTracks() {},
    addTrack() {},
    removeTrack() {},
    updateTrack() {},
    play(startTime: number, endTime?: number) {
      adapter.playCalls.push({ startTime, endTime, afterDispose: adapter.disposed });
    },
    pause() {},
    stop() {},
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
    dispose() {
      adapter.disposed = true;
    },
  };
  return adapter;
}

interface Probe {
  isPlaying: boolean;
  isReady: boolean;
  play: (startTime?: number, playDuration?: number) => Promise<void>;
  stop: () => void;
  pause: () => void;
  seekTo: (time: number) => void;
  playingAnnotationId: string | null;
  currentTime: number;
}

let probe: Probe;

const ProbeChild: React.FC = () => {
  const { isPlaying } = useIsPlaying();
  const { play, stop, pause, seekTo } = usePlaybackControls();
  const { isReady } = useTimeline();
  const { playingAnnotationId } = useActiveAnnotation();
  const { currentTime } = useCurrentTime();
  probe = { isPlaying, isReady, play, stop, pause, seekTo, playingAnnotationId, currentTime };
  return null;
};

// One annotation over the whole clip: playback anywhere is inside it.
const ANNOTATION_STORE = createAnnotationStore([{ id: 'whole', start: 0, end: 4, lines: ['x'] }]);

/** One fake adapter per engine build, in build order. */
let adapters: FakeAdapter[];
/**
 * When set, the NEXT adapter is only delivered once this resolves — the
 * stand-in for an adapter that loads asynchronously, which is what keeps
 * the rebuild window open in a real page.
 */
let buildGate: Promise<void> | null;
/** When set, the NEXT adapter's init() waits for this promise. */
let nextInitGate: Promise<void> | null;
let onError: Mock<(err: Error) => void>;
let onPlayRefused: Mock<(error: Error) => void>;

/** The arrangement of the test: it outlives every engine built on it. */
let arrangement: Arrangement;

/** One fake adapter per engine build; `buildGate` and `nextInitGate` apply to it. */
function makeAdapter(): PlayoutAdapter {
  const adapter = createFakeAdapter();
  adapter.initGate = nextInitGate;
  nextInitGate = null;
  adapters.push(adapter);
  const gate = buildGate;
  buildGate = null;
  // The engine build awaits what `createAdapter` returns.
  return (gate ? gate.then(() => adapter) : adapter) as PlayoutAdapter;
}

function Harness({
  createAdapter,
  zoomLevels,
}: {
  createAdapter: () => PlayoutAdapter;
  zoomLevels?: number[];
}) {
  return (
    <TestProvider
      arrangement={arrangement}
      sampleRate={SAMPLE_RATE}
      annotationStore={ANNOTATION_STORE}
      onError={onError}
      onPlayRefused={onPlayRefused}
      createAdapter={createAdapter}
      zoomLevels={zoomLevels}
    >
      <ProbeChild />
    </TestProvider>
  );
}

const settle = (ms = 60) => new Promise<void>((resolve) => setTimeout(resolve, ms));

// A new `createAdapter` function builds a new engine on the same arrangement;
// each of these makes the same fake adapters.
const firstTracks = () => [makeTrack('track-a', [makeClip(0, 4, 'clip-a')])];
const firstAdapter = () => makeAdapter();
const changedAdapter = () => makeAdapter();
const changedAgainAdapter = () => makeAdapter();

function gate(): { promise: Promise<void>; open: () => void } {
  let open!: () => void;
  const promise = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { promise, open };
}

/** Re-render with a new `createAdapter` and hold the new engine's build open. */
function startGatedRebuild(view: { rerender: (ui: React.ReactElement) => void }): () => void {
  let open!: () => void;
  buildGate = new Promise<void>((resolve) => {
    open = resolve;
  });
  act(() => {
    view.rerender(<Harness createAdapter={changedAdapter} />);
  });
  // The old engine is gone and the new one is not there yet.
  expect(adapters[0].disposed).toBe(true);
  expect(adapters).toHaveLength(2);
  return open;
}

async function mountReady() {
  const view = render(<Harness createAdapter={firstAdapter} />);
  await waitFor(() => expect(probe.isReady).toBe(true));
  expect(adapters).toHaveLength(1);
  return view;
}

describe('play() while the engine is being rebuilt (#675)', () => {
  beforeEach(() => {
    adapters = [];
    arrangement = testArrangement(firstTracks());
    buildGate = null;
    nextInitGate = null;
    onError = vi.fn();
    onPlayRefused = vi.fn();
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(async () => {
    await act(async () => {
      cleanup();
    });
    vi.restoreAllMocks();
  });

  it('starts on the NEW engine once it is ready, never on the disposed one', async () => {
    const view = await mountReady();

    // Tracks change → the old engine is disposed and the new adapter is
    // still being created when Play is pressed.
    const finishBuild = startGatedRebuild(view);
    await act(async () => {
      void probe.play(0);
    });
    // Nothing is playing yet, and the UI must not claim otherwise.
    expect(adapters[0].playCalls).toEqual([]);
    expect(adapters[1].playCalls).toEqual([]);
    expect(probe.isPlaying).toBe(false);

    await act(async () => {
      finishBuild();
      await settle();
    });

    expect(adapters).toHaveLength(2);
    expect(adapters[0].playCalls.filter((c) => c.afterDispose)).toEqual([]);
    expect(adapters[1].playCalls).toEqual([
      { startTime: 0, endTime: undefined, afterDispose: false },
    ]);
    expect(probe.isPlaying).toBe(true);
  });

  it('keeps the requested position and duration for the queued play', async () => {
    const view = await mountReady();

    const finishBuild = startGatedRebuild(view);
    await act(async () => {
      void probe.play(1, 0.5); // selection playback: 1 s → 1.5 s
      finishBuild();
      await settle();
    });

    expect(adapters[1].playCalls).toEqual([{ startTime: 1, endTime: 1.5, afterDispose: false }]);
    expect(probe.isPlaying).toBe(true);
  });

  it('stop() before the new engine is ready cancels the queued play', async () => {
    const view = await mountReady();

    const finishBuild = startGatedRebuild(view);
    await act(async () => {
      void probe.play(0);
      probe.stop();
      finishBuild();
      await settle();
    });

    expect(adapters[0].playCalls.filter((c) => c.afterDispose)).toEqual([]);
    expect(adapters).toHaveLength(2);
    expect(adapters[1].playCalls).toEqual([]);
    expect(probe.isPlaying).toBe(false);
  });

  it('pause() before the new engine is ready cancels the queued play', async () => {
    const view = await mountReady();

    const finishBuild = startGatedRebuild(view);
    await act(async () => {
      void probe.play(0);
      probe.pause();
      finishBuild();
      await settle();
    });

    expect(adapters[0].playCalls.filter((c) => c.afterDispose)).toEqual([]);
    expect(adapters[1].playCalls).toEqual([]);
    expect(probe.isPlaying).toBe(false);
  });

  it('a rebuild that starts while play() is awaiting init() moves the play to the new engine', async () => {
    const view = await mountReady();

    // Hold the first play inside engine.init() (AudioContext resume).
    let openGate!: () => void;
    adapters[0].initGate = new Promise<void>((resolve) => {
      openGate = resolve;
    });
    let playPromise!: Promise<void>;
    act(() => {
      playPromise = probe.play(0);
    });

    // The rebuild begins — and stays in flight — while init() is pending.
    const finishBuild = startGatedRebuild(view);
    await act(async () => {
      openGate();
      await settle();
    });
    expect(probe.isPlaying).toBe(false);
    await act(async () => {
      finishBuild();
      await playPromise;
    });

    expect(adapters).toHaveLength(2);
    expect(adapters[0].playCalls.filter((c) => c.afterDispose)).toEqual([]);
    expect(adapters[1].playCalls).toEqual([
      { startTime: 0, endTime: undefined, afterDispose: false },
    ]);
    expect(probe.isPlaying).toBe(true);
  });

  it('playback already running when the rebuild starts resumes on the new engine', async () => {
    const view = await mountReady();
    await act(async () => {
      await probe.play(0);
    });
    expect(probe.isPlaying).toBe(true);
    expect(adapters[0].playCalls).toHaveLength(1);

    const finishBuild = startGatedRebuild(view);
    await act(async () => {
      await settle();
      finishBuild();
      await settle();
    });

    expect(adapters).toHaveLength(2);
    expect(adapters[0].playCalls.filter((c) => c.afterDispose)).toEqual([]);
    expect(adapters[1].playCalls).toHaveLength(1);
    expect(probe.isPlaying).toBe(true);
  });

  it.each([
    ['a new createAdapter', <Harness createAdapter={changedAdapter} />],
    ['other zoomLevels', <Harness createAdapter={firstAdapter} zoomLevels={[1024, 4096]} />],
  ])('%s while playing: the play goes on at its position on the new engine', async (_, next) => {
    const view = await mountReady();
    await act(async () => {
      await probe.play(1);
    });
    adapters[0].seek(2.5); // the fake clock: the play has reached 2.5 s
    await act(async () => {
      view.rerender(next);
      await settle();
    });
    expect(adapters).toHaveLength(2);
    expect(adapters[0].disposed).toBe(true);
    expect(adapters[1].playCalls).toEqual([
      { startTime: 2.5, endTime: undefined, afterDispose: false },
    ]);
    expect(probe.isPlaying).toBe(true);
    expect(onPlayRefused).not.toHaveBeenCalled();
  });

  // #726 ruling 13: a rebuild is not a cursor move.
  it('a rebuild while paused keeps the pause place, and Stop returns to where the paused play began', async () => {
    const view = await mountReady();
    await act(async () => {
      await probe.play(1);
    });
    adapters[0].seek(4); // the fake clock: the play has reached 4 s
    await act(async () => {
      probe.pause();
      await settle();
    });
    expect(probe.currentTime).toBe(4);

    await act(async () => {
      view.rerender(<Harness createAdapter={changedAdapter} />);
      await settle();
    });
    expect(adapters).toHaveLength(2);
    expect(adapters[1].playCalls).toEqual([]);
    expect(probe.currentTime).toBe(4);

    await act(async () => {
      probe.stop();
      await settle();
    });
    expect(probe.currentTime).toBe(1);
  });

  it('a seek while paused, then a rebuild: Stop leaves the cursor where it was moved', async () => {
    const view = await mountReady();
    await act(async () => {
      await probe.play(1);
    });
    await act(async () => {
      probe.pause();
      probe.seekTo(3);
      await settle();
    });
    await act(async () => {
      view.rerender(<Harness createAdapter={changedAdapter} />);
      await settle();
    });
    expect(adapters).toHaveLength(2);
    await act(async () => {
      probe.stop();
      await settle();
    });
    expect(probe.currentTime).toBe(3);
  });

  // #688: the transport buttons are `seekTo` only. Until then Rewind and the
  // skips called `play(t)` themselves, which re-pointed the waiting resume;
  // `seekTo` needed a live engine and left the resume at the old position.
  it('seekTo while playback waits for the rebuilt engine re-points the resume', async () => {
    const view = await mountReady();
    await act(async () => {
      await probe.play(1);
    });
    expect(probe.isPlaying).toBe(true);

    const finishBuild = startGatedRebuild(view);
    await act(async () => {
      await settle();
      probe.seekTo(3);
      await settle();
      finishBuild();
      await settle();
    });

    expect(adapters[0].playCalls.filter((c) => c.afterDispose)).toEqual([]);
    expect(adapters[1].playCalls).toHaveLength(1);
    expect(adapters[1].playCalls[0].startTime).toBe(3);
    expect(probe.isPlaying).toBe(true);
  });

  // As a new selection does: one mechanism (#1270).
  it('seekTo while a play waits for the rebuilt engine: it starts there, and Stop returns there', async () => {
    const view = await mountReady();
    const finishBuild = startGatedRebuild(view);
    await act(async () => {
      void probe.play(1);
      probe.seekTo(3);
      finishBuild();
      await settle();
    });
    expect(adapters[1].playCalls).toHaveLength(1);
    expect(adapters[1].playCalls[0].startTime).toBe(3);
    expect(probe.isPlaying).toBe(true);
    await act(async () => {
      probe.stop();
      await settle();
    });
    expect(probe.currentTime).toBe(3);
  });

  it('seekTo while stopped during a rebuild starts nothing', async () => {
    const view = await mountReady();
    const finishBuild = startGatedRebuild(view);
    await act(async () => {
      await settle();
      probe.seekTo(3);
      finishBuild();
      await settle();
    });
    expect(adapters[1].playCalls).toEqual([]);
    expect(probe.isPlaying).toBe(false);
  });

  it('a play that starts between the commit of a new createAdapter and the rebuild effect is carried over', async () => {
    // React commits the new `createAdapter` and runs the rebuild effect in a LATER
    // task. A play() whose init() resolves in between starts the old engine,
    // which the effect then disposes. React's `isPlaying` is still a render
    // behind at that point, so "was it playing?" comes from the play state.
    //
    // Reproducing that ordering needs real scheduling (act() flushes effects
    // before microtasks): the `createAdapter` change is made outside act(), and a
    // layout effect — which runs inside the commit — releases init().
    let openInit!: () => void;
    let setAdapterOutsideAct!: (createAdapter: () => PlayoutAdapter) => void;
    const StatefulHarness: React.FC = () => {
      const [createAdapter, setCreateAdapter] = React.useState<() => PlayoutAdapter>(
        () => firstAdapter
      );
      setAdapterOutsideAct = (next) => setCreateAdapter(() => next);
      const committed = React.useRef(createAdapter);
      React.useLayoutEffect(() => {
        if (committed.current !== createAdapter) {
          committed.current = createAdapter;
          openInit(); // the play() continuation is now the next microtask
        }
      }, [createAdapter]);
      return <Harness createAdapter={createAdapter} />;
    };
    render(<StatefulHarness />);
    await waitFor(() => expect(probe.isReady).toBe(true));

    adapters[0].initGate = new Promise<void>((resolve) => {
      openInit = resolve;
    });
    let openBuild!: () => void;
    buildGate = new Promise<void>((resolve) => {
      openBuild = resolve;
    });

    const actEnvironment = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
    const previous = actEnvironment.IS_REACT_ACT_ENVIRONMENT;
    actEnvironment.IS_REACT_ACT_ENVIRONMENT = false;
    try {
      void probe.play(1.5); // parked inside engine.init()
      // Its own render first: in one commit with the new function React would
      // flush the rebuild effect at once.
      await settle();
      setAdapterOutsideAct(changedAdapter);
      await settle(150);
      // The play reached the old engine before the effect disposed it.
      expect(adapters[0].playCalls).toEqual([
        { startTime: 1.5, endTime: undefined, afterDispose: false },
      ]);
      expect(adapters[0].disposed).toBe(true);
      openBuild();
      await settle(150);
    } finally {
      actEnvironment.IS_REACT_ACT_ENVIRONMENT = previous;
    }

    expect(adapters).toHaveLength(2);
    expect(adapters[1].playCalls).toHaveLength(1);
    expect(adapters[1].playCalls[0]).toMatchObject({ startTime: 1.5, afterDispose: false });
    expect(probe.isPlaying).toBe(true);
  });

  describe('stop / pause while a rebuild that began DURING playback is in flight', () => {
    it.each(['stop', 'pause'] as const)(
      '%s() ends playback: isPlaying resets and the new engine stays silent',
      async (control) => {
        const view = await mountReady();
        await act(async () => {
          await probe.play(0);
        });
        expect(probe.isPlaying).toBe(true);

        const finishBuild = startGatedRebuild(view);
        // No engine exists right now — the control must still take effect.
        act(() => {
          probe[control]();
        });
        expect(probe.isPlaying).toBe(false);

        await act(async () => {
          finishBuild();
          await settle();
        });
        expect(adapters[1].playCalls).toEqual([]);
        expect(probe.isPlaying).toBe(false);
      }
    );
  });

  it('a resume handed over while ITS init() was pending starts on the engine that replaced it', async () => {
    const view = await mountReady();
    await act(async () => {
      await probe.play(0);
    });

    // Rebuild 1 → engine B, whose init() (the resume's) is held open.
    const initB = gate();
    nextInitGate = initB.promise;
    await act(async () => {
      view.rerender(<Harness createAdapter={changedAdapter} />);
      await settle();
    });
    expect(adapters).toHaveLength(2);
    expect(adapters[1].playCalls).toEqual([]); // parked in B.init()

    // Rebuild 2 → engine C is built and assigned while B.init() is pending.
    await act(async () => {
      view.rerender(<Harness createAdapter={changedAgainAdapter} />);
      await settle();
    });
    expect(adapters).toHaveLength(3);

    await act(async () => {
      initB.open();
      await settle();
    });

    expect(adapters[1].playCalls).toEqual([]);
    expect(adapters[2].playCalls).toHaveLength(1);
    expect(probe.isPlaying).toBe(true);
  });

  it('stop() while play() is awaiting init() across a rebuild is final', async () => {
    const view = await mountReady();
    const init = gate();
    adapters[0].initGate = init.promise;
    let playPromise!: Promise<void>;
    act(() => {
      playPromise = probe.play(0); // parked in init()
    });
    const finishBuild = startGatedRebuild(view);
    act(() => {
      probe.stop(); // the user changed their mind
    });

    await act(async () => {
      init.open();
      await playPromise;
      finishBuild();
      await settle();
    });

    expect(adapters[1].playCalls).toEqual([]);
    expect(probe.isPlaying).toBe(false);
  });

  it.each(['stop', 'pause'] as const)(
    '%s() while play() is awaiting init() cancels it without a rebuild',
    async (cancel) => {
      await mountReady();
      const init = gate();
      adapters[0].initGate = init.promise;
      let playPromise!: Promise<void>;
      act(() => {
        playPromise = probe.play(0);
        probe[cancel]();
      });
      await act(async () => {
        init.open();
        await playPromise;
        await settle();
      });

      expect(adapters[0].playCalls).toEqual([]);
      expect(probe.isPlaying).toBe(false);
    }
  );

  it('a newer play queued during the rebuild is not replaced by an older one finishing init()', async () => {
    const view = await mountReady();
    const init = gate();
    adapters[0].initGate = init.promise;
    let olderPlay!: Promise<void>;
    act(() => {
      olderPlay = probe.play(0); // parked in init()
    });
    const finishBuild = startGatedRebuild(view);
    await act(async () => {
      void probe.play(5); // queued for the new engine
      init.open();
      await settle();
      finishBuild();
      await olderPlay;
    });

    expect(adapters[1].playCalls).toEqual([
      { startTime: 5, endTime: undefined, afterDispose: false },
    ]);
  });

  it('a play that outlives a FAILED build is dropped, not replayed on a later rebuild', async () => {
    const view = await mountReady();
    const init = gate();
    adapters[0].initGate = init.promise;
    let playPromise!: Promise<void>;
    act(() => {
      playPromise = probe.play(0); // parked in init()
    });

    // The rebuild fails: no engine is coming.
    buildGate = Promise.reject(new Error('adapter failed to load'));
    buildGate.catch(() => {});
    await act(async () => {
      view.rerender(<Harness createAdapter={changedAdapter} />);
      await settle();
    });
    await act(async () => {
      init.open();
      await playPromise;
      await settle();
    });

    // A later, successful rebuild must not start playback by itself.
    await act(async () => {
      view.rerender(<Harness createAdapter={changedAgainAdapter} />);
      await settle();
    });
    const last = adapters[adapters.length - 1];
    expect(last.disposed).toBe(false);
    expect(last.playCalls).toEqual([]);
    expect(probe.isPlaying).toBe(false);
  });

  it('a resume whose new engine refuses to init ends as a refused play, and no later rebuild replays it (#870)', async () => {
    const view = await mountReady();
    await act(async () => {
      await probe.play(1);
    });
    const finishBuild = startGatedRebuild(view);
    adapters[1].init = async () => {
      throw new Error('no audio context');
    };
    await act(async () => {
      finishBuild();
      await settle();
    });
    expect(probe.isPlaying).toBe(false);
    expect(probe.currentTime).toBe(1);
    expect(console.warn).toHaveBeenCalledWith(
      '[waveform-playlist] Playback failed:',
      expect.any(Error)
    );
    expect(onPlayRefused).toHaveBeenCalledTimes(1);
    expect((onPlayRefused.mock.calls[0][0] as Error).message).toBe('no audio context');
    expect(onError).not.toHaveBeenCalled();

    // Nothing is waiting any more: a later rebuild starts nothing by itself.
    await act(async () => {
      view.rerender(<Harness createAdapter={changedAgainAdapter} />);
      await settle();
    });
    expect(adapters).toHaveLength(3);
    expect(adapters[2].playCalls).toEqual([]);
    expect(probe.isPlaying).toBe(false);
  });

  it('a refused init on an engine already replaced does not end the play the new engine started', async () => {
    const view = await mountReady();
    await act(async () => {
      await probe.play(1);
    });

    // Rebuild 1 → engine B, whose init() (the resume's) is held open.
    let refuseB!: (err: Error) => void;
    nextInitGate = new Promise<void>((_, reject) => {
      refuseB = reject;
    });
    await act(async () => {
      view.rerender(<Harness createAdapter={changedAdapter} />);
      await settle();
    });
    // Rebuild 2 → engine C takes the resume and plays.
    await act(async () => {
      view.rerender(<Harness createAdapter={changedAgainAdapter} />);
      await settle();
    });
    expect(adapters[2].playCalls).toHaveLength(1);
    expect(probe.isPlaying).toBe(true);

    await act(async () => {
      refuseB(new Error('no audio context'));
      await settle();
    });
    expect(probe.isPlaying).toBe(true);
    expect(adapters[2].playCalls).toHaveLength(1);
  });

  /** Rebuild to engine B with B's init() held open; returns B's refusal. */
  async function rebuildWithRefusableInit(view: {
    rerender: (ui: React.ReactElement) => void;
  }): Promise<(err: Error) => void> {
    let refuse!: (err: Error) => void;
    nextInitGate = new Promise<void>((_, reject) => {
      refuse = reject;
    });
    nextInitGate.catch(() => {});
    await act(async () => {
      view.rerender(<Harness createAdapter={changedAdapter} />);
      await settle();
    });
    expect(adapters).toHaveLength(2);
    return refuse;
  }

  it('a seek while the rebuilt engine inits ends as a refused play when that init is refused (#870)', async () => {
    const view = await mountReady();
    await act(async () => {
      await probe.play(1);
    });
    const refuseB = await rebuildWithRefusableInit(view);
    act(() => probe.seekTo(2));
    await act(async () => {
      refuseB(new Error('no audio context'));
      await settle();
    });
    expect(probe.isPlaying).toBe(false);
    expect(probe.currentTime).toBe(2);
    // Once: the seek's play; the resume it replaced only warns.
    expect(onPlayRefused).toHaveBeenCalledTimes(1);
    expect(probe.playingAnnotationId).toBeNull();
    expect(console.warn).toHaveBeenCalledWith(
      '[waveform-playlist] Playback failed:',
      expect.any(Error)
    );
  });

  it('a play while the rebuilt engine inits ends as a refused play when that init is refused (#870)', async () => {
    const view = await mountReady();
    await act(async () => {
      await probe.play(1);
    });
    const refuseB = await rebuildWithRefusableInit(view);
    let playPromise!: Promise<void>;
    act(() => {
      playPromise = probe.play(3);
    });
    await act(async () => {
      refuseB(new Error('no audio context'));
      await playPromise;
      await settle();
    });
    expect(probe.isPlaying).toBe(false);
    expect(probe.currentTime).toBe(3);
  });

  it('a play whose init is refused after its engine was replaced goes to the replacement', async () => {
    const view = await mountReady();
    await act(async () => {
      await probe.play(1);
    });
    const refuseB = await rebuildWithRefusableInit(view);
    let playPromise!: Promise<void>;
    act(() => {
      playPromise = probe.play(2); // waits in B.init()
    });
    // Engine C is built and assigned while B.init() is pending.
    await act(async () => {
      view.rerender(<Harness createAdapter={changedAgainAdapter} />);
      await settle();
    });
    expect(adapters).toHaveLength(3);
    await act(async () => {
      refuseB(new Error('disposed'));
      await playPromise;
      await settle();
    });
    expect(adapters[2].playCalls).toEqual([
      { startTime: 2, endTime: undefined, afterDispose: false },
    ]);
    expect(probe.isPlaying).toBe(true);
  });

  it('a refused init of a play a pause made obsolete changes nothing but a warning', async () => {
    const view = await mountReady();
    await act(async () => {
      await probe.play(1);
    });
    const refuseB = await rebuildWithRefusableInit(view);
    let playPromise!: Promise<void>;
    act(() => {
      playPromise = probe.play(2.5); // waits in B.init()
    });
    act(() => probe.seekTo(0.7));
    act(() => probe.pause());
    await act(async () => {
      refuseB(new Error('no audio context'));
      await playPromise;
      await settle();
    });
    expect(probe.isPlaying).toBe(false);
    expect(probe.currentTime).toBe(0.7);
    // One each: the resume play(2.5) replaced, and play(2.5), which seekTo(0.7)
    // moved and the pause made obsolete.
    const replaced = vi
      .mocked(console.warn)
      .mock.calls.filter(([message]) =>
        String(message).startsWith(
          '[waveform-playlist] A play that is no longer waited for could not start'
        )
      );
    expect(replaced).toHaveLength(2);
    // No play was refused that still mattered: nothing for the app.
    expect(onPlayRefused).not.toHaveBeenCalled();
    expect(console.warn).not.toHaveBeenCalledWith(
      '[waveform-playlist] Playback failed:',
      expect.anything()
    );
  });

  it('a first play whose init is refused ends as a refused play (#870)', async () => {
    await mountReady();
    adapters[0].init = async () => {
      throw new Error('no audio context');
    };
    await act(async () => {
      await probe.play(1);
    });
    expect(probe.isPlaying).toBe(false);
    expect(probe.currentTime).toBe(1);
  });

  it('a refused init while the next engine is still being built leaves the resume to it', async () => {
    const view = await mountReady();
    await act(async () => {
      await probe.play(1);
    });
    const refuseB = await rebuildWithRefusableInit(view);
    // Rebuild 2 → engine C, held in its build: no engine, the resume waits.
    let openC!: () => void;
    buildGate = new Promise<void>((resolve) => {
      openC = resolve;
    });
    act(() => {
      view.rerender(<Harness createAdapter={changedAgainAdapter} />);
    });
    await act(async () => {
      refuseB(new Error('disposed'));
      await settle();
    });
    await act(async () => {
      openC();
      await settle();
    });
    expect(adapters[2].playCalls).toHaveLength(1);
    expect(probe.isPlaying).toBe(true);
  });

  it('a refused init after a pause took the waiting resume changes nothing', async () => {
    const view = await mountReady();
    await act(async () => {
      await probe.play(1);
    });
    const refuseB = await rebuildWithRefusableInit(view);
    act(() => probe.pause());
    await act(async () => {
      refuseB(new Error('no audio context'));
      await settle();
    });
    expect(probe.isPlaying).toBe(false);
    // The pause ended it; the refusal is not reported as a refused play.
    expect(console.warn).not.toHaveBeenCalledWith(
      '[waveform-playlist] Playback failed:',
      expect.anything()
    );
  });

  it('a resume whose new engine refuses to play ends as a refused play at its position (#870)', async () => {
    const view = await mountReady();
    await act(async () => {
      await probe.play(1);
    });
    const finishBuild = startGatedRebuild(view);
    adapters[1].play = () => {
      throw new Error('no audio');
    };
    await act(async () => {
      finishBuild();
      await settle();
    });
    expect(probe.isPlaying).toBe(false);
    expect(probe.currentTime).toBe(1);
    expect(probe.playingAnnotationId).toBeNull();
  });

  it('a rebuild that fails during playback leaves nothing shown as playing (#1080)', async () => {
    const view = await mountReady();
    await act(async () => {
      await probe.play(1);
      await settle();
    });
    expect(probe.playingAnnotationId).toBe('whole');

    buildGate = Promise.reject(new Error('adapter failed to load'));
    buildGate.catch(() => {});
    await act(async () => {
      view.rerender(<Harness createAdapter={changedAdapter} />);
      await settle();
    });

    expect(probe.isPlaying).toBe(false);
    expect(probe.playingAnnotationId).toBeNull();
  });

  it('play() with no rebuild in flight still starts immediately', async () => {
    await mountReady();
    await act(async () => {
      await probe.play(2);
    });

    expect(adapters[0].playCalls).toEqual([
      { startTime: 2, endTime: undefined, afterDispose: false },
    ]);
    expect(probe.isPlaying).toBe(true);
  });
});
