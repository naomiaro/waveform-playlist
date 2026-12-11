// @vitest-environment jsdom
//
// #811: the provider disposed its engine (and the adapter with it) only from
// the cleanup of the loading effect's full-build path; after any of its other
// paths an unmount disposed nothing. Since #812 there is one path: an engine
// is built on the arrangement on mount and when `createAdapter` (its identity)
// or the zoom levels change, a track edit builds nothing, and every cleanup of the build effect
// disposes. One case per remaining way the provider can be left: after a
// build, after track edits, while a build is in flight, after a failed build,
// StrictMode, an <Activity> hide, and playback across each.
import './jsdom-polyfills'; // must be first — sets globals the import graph needs
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, act, waitFor, cleanup } from '@testing-library/react';
import React, { StrictMode } from 'react';
import { TestProvider, testArrangement } from './helpers/arrangementProvider';
import {
  useEngineRefs,
  useIsPlaying,
  usePlaybackControls,
  useTimeline,
} from '../contexts/providerContexts';
import type { ClipTrack, AudioClip } from '@waveform-playlist/core';
import type { Arrangement, PlayoutAdapter, EditorEngine } from '@waveform-playlist/engine';

if (typeof globalThis.requestAnimationFrame === 'undefined') {
  globalThis.requestAnimationFrame = (cb: FrameRequestCallback) =>
    setTimeout(() => cb(performance.now()), 16) as unknown as number;
  globalThis.cancelAnimationFrame = (id: number) => clearTimeout(id);
}

const SAMPLE_RATE = 48000;

function makeClip(id: string, startSample = 0): AudioClip {
  return {
    id,
    start: startSample / SAMPLE_RATE,
    duration: 4,
    offset: 0,
    sourceDuration: 4,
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

function makeAdapter() {
  return {
    audioContext: {
      currentTime: 0,
      sampleRate: SAMPLE_RATE,
      state: 'running',
      outputLatency: 0,
    } as unknown as AudioContext,
    ppqn: 960,
    init: vi.fn(async () => {}),
    setTracks: vi.fn(),
    addTrack: vi.fn(),
    removeTrack: vi.fn(),
    updateTrack: vi.fn(),
    play: vi.fn(),
    pause: vi.fn(),
    stop: vi.fn(),
    seek: vi.fn(),
    getCurrentTime: () => 0,
    isPlaying: () => false,
    setMasterVolume: vi.fn(),
    setTrackVolume: vi.fn(),
    setTrackMute: vi.fn(),
    setTrackSolo: vi.fn(),
    setTrackPan: vi.fn(),
    setLoop: vi.fn(),
    setSoundFontCache: vi.fn(),
    dispose: vi.fn(),
  };
}
type FakeAdapter = ReturnType<typeof makeAdapter>;

let adapters: FakeAdapter[];
let failNextAdapter: boolean;
const createAdapter = () => {
  if (failNextAdapter) {
    failNextAdapter = false;
    throw new Error('adapter creation failed');
  }
  const adapter = makeAdapter();
  adapters.push(adapter);
  return adapter as unknown as PlayoutAdapter;
};

let engineRef: React.RefObject<EditorEngine | null>;
let isReady: boolean;
let isPlaying: boolean;
let play: (startTime?: number) => Promise<void>;
let getAudioContextTime: () => number;
let arrangement: Arrangement;

const Probe: React.FC = () => {
  const engineRefs = useEngineRefs();
  engineRef = engineRefs.playoutRef;
  getAudioContextTime = engineRefs.getAudioContextTime;
  isReady = useTimeline().isReady;
  isPlaying = useIsPlaying().isPlaying;
  play = usePlaybackControls().play;
  return null;
};

// The provider on the test's arrangement; a new `createAdapter` function
// builds a new engine on it.
const App: React.FC<{ createAdapter?: () => PlayoutAdapter }> = ({
  createAdapter: create = createAdapter,
}) => (
  <TestProvider arrangement={arrangement} sampleRate={SAMPLE_RATE} createAdapter={create}>
    <Probe />
  </TestProvider>
);

const settle = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
  });

const disposeCounts = () => adapters.map((adapter) => adapter.dispose.mock.calls.length);

const drums = () => makeTrack('t1', [makeClip('c1')]);
// Another function that makes the same adapters: a rebuild.
const createAdapterB = () => createAdapter();

function reset() {
  adapters = [];
  failNextAdapter = false;
  isReady = false;
  isPlaying = false;
  arrangement = testArrangement([drums()]);
}

describe('WebAudioProvider disposes its engine on unmount (#811)', () => {
  beforeEach(reset);

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('after the initial build', async () => {
    const view = render(<App />);
    await waitFor(() => expect(isReady).toBe(true));

    view.unmount();

    expect(disposeCounts()).toEqual([1]);
  });

  it('after track edits (an add, a clip move, the timeline emptied): one engine, disposed once', async () => {
    const view = render(<App />);
    await waitFor(() => expect(isReady).toBe(true));

    await act(async () => {
      arrangement.addTrack(makeTrack('t2', [makeClip('c2')]));
      arrangement.moveClip('t1', 'c1', 1);
      arrangement.removeTrack('t1');
      arrangement.removeTrack('t2');
    });
    await settle();
    expect(adapters).toHaveLength(1);
    expect(adapters[0].addTrack).toHaveBeenCalledTimes(1);
    expect(adapters[0].dispose).not.toHaveBeenCalled();

    view.unmount();

    expect(disposeCounts()).toEqual([1]);
  });

  it('while a build is in flight: the adapter that arrives after the unmount is disposed', async () => {
    let deliver!: () => void;
    const held = makeAdapter();
    const holding = () => {
      adapters.push(held);
      return new Promise<FakeAdapter>((resolve) => {
        deliver = () => resolve(held);
      }) as unknown as PlayoutAdapter;
    };
    const view = render(<App createAdapter={holding} />);
    await settle();
    expect(engineRef.current).toBeNull();

    view.unmount();
    await act(async () => {
      deliver();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(disposeCounts()).toEqual([1]);
  });

  it('after a failed build: nothing is left to dispose, and the unmount disposes nothing twice', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const view = render(<App />);
    await waitFor(() => expect(isReady).toBe(true));
    failNextAdapter = true;
    view.rerender(<App createAdapter={createAdapterB} />);
    await settle();
    expect(engineRef.current).toBeNull();
    expect(disposeCounts()).toEqual([1]);

    view.unmount();

    expect(disposeCounts()).toEqual([1]);
  });

  it('under StrictMode: the engine survives the mount, cleanup, mount and goes on unmount', async () => {
    const view = render(
      <StrictMode>
        <App />
      </StrictMode>
    );
    await waitFor(() => expect(isReady).toBe(true));
    const live = adapters[adapters.length - 1];
    expect(engineRef.current).not.toBeNull();
    expect(live.dispose).not.toHaveBeenCalled();
    // Every adapter but the live one was disposed (the first build was cancelled).
    expect(adapters.slice(0, -1).every((a) => a.dispose.mock.calls.length === 1)).toBe(true);

    await act(async () => {
      arrangement.addTrack(makeTrack('t2', [makeClip('c2')]));
    });
    expect(adapters[adapters.length - 1]).toBe(live);
    expect(live.dispose).not.toHaveBeenCalled();

    view.unmount();

    expect(disposeCounts().every((count) => count === 1)).toBe(true);
  });

  // An <Activity> hide runs the same cleanups as an unmount; the reveal runs
  // the build effect again. A clip edit made in the commit of the hide is the
  // arrangement's, so the rebuilt engine has it.
  it('rebuilds on an <Activity> reveal after a hide that disposed it, with the edit made meanwhile', async () => {
    const tree = (mode: 'visible' | 'hidden') => (
      <React.Activity mode={mode}>
        <App />
      </React.Activity>
    );
    const view = render(tree('visible'));
    await waitFor(() => expect(isReady).toBe(true));

    await act(async () => {
      arrangement.moveClip('t1', 'c1', 1);
      view.rerender(tree('hidden'));
    });
    await settle();
    expect(disposeCounts()).toEqual([1]);

    view.rerender(tree('visible'));
    await waitFor(() => expect(adapters).toHaveLength(2));
    await waitFor(() => expect(engineRef.current).not.toBeNull());
    expect(adapters[1].dispose).not.toHaveBeenCalled();
    // The rebuilt engine has the moved clip.
    const given = adapters[1].setTracks.mock.lastCall![0] as ClipTrack[];
    expect(given[0].clips[0].start).toBe(1);
  });
});

// Maintainer's choice (2026-11-13): a provider hidden in an <Activity> during
// playback stops its audio (the engine is disposed with the hide) and resumes
// from where it was hidden when it is shown again.
describe('playback across an unmount or an <Activity> hide (#811)', () => {
  beforeEach(reset);

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  const startPlayingAt = async (seconds: number) => {
    await act(async () => {
      await play(1);
    });
    expect(isPlaying).toBe(true);
    expect(adapters[0].play).toHaveBeenCalled();
    // Where the transport has got to when the provider goes away.
    adapters[0].getCurrentTime = () => seconds;
  };

  it('an unmount during playback disposes the playing adapter', async () => {
    const view = render(<App />);
    await waitFor(() => expect(isReady).toBe(true));
    await act(async () => {
      arrangement.addTrack(makeTrack('t2', [makeClip('c2')]));
    });
    await startPlayingAt(2.5);

    view.unmount();

    expect(disposeCounts()).toEqual([1]);
  });

  it('a hide during playback stops the audio; the reveal resumes where it was hidden', async () => {
    const tree = (mode: 'visible' | 'hidden') => (
      <React.Activity mode={mode}>
        <App />
      </React.Activity>
    );
    const view = render(tree('visible'));
    await waitFor(() => expect(isReady).toBe(true));
    await act(async () => {
      arrangement.addTrack(makeTrack('t2', [makeClip('c2')]));
    });
    await startPlayingAt(2.5);

    view.rerender(tree('hidden'));
    await settle();
    expect(disposeCounts()).toEqual([1]);

    view.rerender(tree('visible'));
    await waitFor(() => expect(adapters).toHaveLength(2));
    await waitFor(() => expect(adapters[1].play).toHaveBeenCalled());
    expect(adapters[1].play.mock.calls[0][0]).toBe(2.5);
    expect(isPlaying).toBe(true);
    expect(adapters[1].dispose).not.toHaveBeenCalled();
  });
});

describe('adapterRef never points at a disposed adapter (#811)', () => {
  beforeEach(reset);

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  // A failure to create the replacement adapter must not dispose the old one
  // a second time.
  it('a rebuild whose adapter creation fails does not dispose the old adapter again', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const view = render(<App />);
    await waitFor(() => expect(isReady).toBe(true));
    await act(async () => {
      arrangement.addTrack(makeTrack('t2', [makeClip('c2')]));
    });

    failNextAdapter = true;
    view.rerender(<App createAdapter={createAdapterB} />);
    await settle();

    expect(disposeCounts()).toEqual([1]);
  });
});

// #1023: an engine whose disposal throws (here its adapter's
// `onPlaybackEnded(null)`) is let go of all the same, and the throw is warned,
// as `<daw-editor>` does: it reaches neither the unmount nor an error boundary.
describe('an engine whose disposal throws (#1023)', () => {
  beforeEach(() => {
    reset();
    engineSeenOnRelease = undefined;
    clockSeenOnRelease = undefined;
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  // What the provider showed when the disposal reached the adapter.
  let engineSeenOnRelease: EditorEngine | null | undefined;
  let clockSeenOnRelease: number | undefined;
  const throwingOnRelease = () => {
    const adapter = createAdapter() as unknown as FakeAdapter & {
      onPlaybackEnded: (callback: (() => void) | null) => void;
    };
    // A clock that is not 0, so a clock still reading this adapter shows.
    (adapter.audioContext as { currentTime: number }).currentTime = 7;
    adapter.onPlaybackEnded = (callback) => {
      if (callback !== null) return;
      engineSeenOnRelease = engineRef.current;
      clockSeenOnRelease = getAudioContextTime();
      throw new Error('release failed');
    };
    return adapter as unknown as PlayoutAdapter;
  };

  it('an unmount does not throw, warns, and leaves no engine reachable', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const onError = vi.fn();
    const view = render(
      <TestProvider
        arrangement={arrangement}
        sampleRate={SAMPLE_RATE}
        createAdapter={throwingOnRelease}
        onError={onError}
      >
        <Probe />
      </TestProvider>
    );
    await waitFor(() => expect(isReady).toBe(true));
    const refs = engineRef;

    expect(() => view.unmount()).not.toThrow();

    expect(refs.current).toBeNull();
    // Let go of before the disposal ran, not after it.
    expect(engineSeenOnRelease).toBeNull();
    // The clock reads adapterRef: 0 once the adapter is let go of.
    expect(clockSeenOnRelease).toBe(0);
    // The engine attempts every step: the adapter is disposed all the same.
    expect(disposeCounts()).toEqual([1]);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('release failed'));
    expect(onError).not.toHaveBeenCalled();
  });

  it('a rebuild in the same mount builds the next engine, and the provider stays mounted', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const view = render(<App createAdapter={throwingOnRelease} />);
    await waitFor(() => expect(isReady).toBe(true));
    const first = engineRef.current;

    view.rerender(<App createAdapter={createAdapterB} />);
    await waitFor(() => expect(adapters).toHaveLength(2));
    await waitFor(() => expect(engineRef.current).not.toBeNull());

    expect(engineRef.current).not.toBe(first);
    expect(disposeCounts()).toEqual([1, 0]);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('release failed'));
    expect(isReady).toBe(true);
  });
});
