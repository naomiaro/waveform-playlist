// @vitest-environment jsdom
//
// Regression test for final-review CRITICAL 1 (fix/annotation-playback-followups,
// #608 follow-up): EditorEngine now stops ITSELF (via a queued microtask) when
// a bounded play(start, end) completes on an adapter that reports onPlaybackEnded
// (the Tone path). That self-stop rewinds the engine's own current time to
// playStartPosition BEFORE the rAF loop's own end-of-playback check
// (`time >= playbackEndTimeRef`) can ever observe it — so that check never
// fires, and without a mirror React `isPlaying` stays `true`
// forever with the playhead frozen at the rewound position.
//
// The fix subscribes the provider to the engine's 'stop' event and mirrors it
// into React state (isPlaying, animation loop, time refs) — see
// WebAudioProvider.tsx's `engine.on('stop', ...)` handler and the
// `suppressEngineStopMirrorRef` guard around provider-initiated restarts.
//
// This test drives the mirror directly by capturing the adapter's
// onPlaybackEnded callback (EditorEngine subscribes to it in its
// constructor) and invoking it without ever advancing the adapter's clock
// past the bound — proving the rAF loop's own end-time detection could not
// have caught this on its own.
import './jsdom-polyfills'; // must be first — sets globals the import graph needs
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, act, waitFor, cleanup } from '@testing-library/react';
import React from 'react';
import { TestProvider } from './helpers/arrangementProvider';
import {
  usePlaybackControls,
  useTimeline,
  useIsPlaying,
  useCurrentTime,
} from '../contexts/providerContexts';
import type { ClipTrack, AudioClip, AnnotationStore } from '@waveform-playlist/core';
import { createAnnotationStore } from '@waveform-playlist/core';
import type { PlayoutAdapter } from '@waveform-playlist/engine';

// jsdom only provides requestAnimationFrame with pretendToBeVisual — polyfill
// with a short timeout so the provider's animation loop actually ticks.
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
  setNow(seconds: number): void;
  /** Simulates the Tone adapter's scheduleOnce completion firing (#608). */
  triggerPlaybackEnded(): void;
  /** The next stop() throws, as an adapter whose transport refuses would. */
  failNextStop(): void;
  /** The next seek() to this time throws. */
  failSeekTo(time: number): void;
}

// Mirrors the onPlaybackEnded-capable fake adapter pattern from the engine/
// playout #608 test suites, adapted for a browser-provider-level mount.
function createFakeAdapter(): FakeAdapter {
  let now = 0;
  let endedCallback: (() => void) | null = null;
  let stopFails = false;
  let seekFailsAt: number | null = null;
  return {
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
    play() {},
    pause() {},
    stop() {
      if (!stopFails) return;
      stopFails = false;
      throw new Error('stop refused');
    },
    seek(time: number) {
      if (time === seekFailsAt) {
        seekFailsAt = null;
        throw new Error('seek refused');
      }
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
    onPlaybackEnded(callback: (() => void) | null) {
      endedCallback = callback;
    },
    setNow(seconds: number) {
      now = seconds;
    },
    triggerPlaybackEnded() {
      endedCallback?.();
    },
    failNextStop() {
      stopFails = true;
    },
    failSeekTo(time: number) {
      seekFailsAt = time;
    },
  };
}

interface Probe {
  isPlaying: boolean;
  isReady: boolean;
  currentTime: number;
  play: (startTime?: number, playDuration?: number) => Promise<void>;
  pause: () => void;
  stop: () => void;
  playAnnotation: ReturnType<typeof usePlaybackControls>['playAnnotation'];
  setSelection: (start: number, end: number) => void;
}

let probe: Probe;

const ProbeChild: React.FC = () => {
  const { isPlaying } = useIsPlaying();
  const { play, pause, stop, playAnnotation, setSelection } = usePlaybackControls();
  const { isReady } = useTimeline();
  const { currentTime } = useCurrentTime();
  probe = {
    isPlaying,
    isReady,
    currentTime,
    play,
    pause,
    stop,
    playAnnotation,
    setSelection,
  };
  return null;
};

function mountProvider(
  adapter: FakeAdapter,
  tracks: ClipTrack[],
  annotationStore?: AnnotationStore,
  callbacks: { onError?: (err: Error) => void; onPlayRefused?: (error: Error) => void } = {}
) {
  return render(
    <TestProvider
      tracks={tracks}
      sampleRate={SAMPLE_RATE}
      createAdapter={() => adapter}
      annotationStore={annotationStore}
      onError={callbacks.onError}
      onPlayRefused={callbacks.onPlayRefused}
    >
      <ProbeChild />
    </TestProvider>
  );
}

// Flushes the queueMicrotask EditorEngine defers its self-stop through
// (constructor's onPlaybackEnded subscription — see engine/CLAUDE.md).
const flushEngineMicrotask = () => Promise.resolve().then(() => Promise.resolve());

describe('engine-initiated stop mirror (final-review CRITICAL 1, #608 follow-up)', () => {
  beforeEach(() => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(async () => {
    await act(async () => {
      cleanup();
    });
    vi.restoreAllMocks();
  });

  it('mirrors an engine-initiated bounded-playback stop into isPlaying=false', async () => {
    const adapter = createFakeAdapter();
    const trackA = makeTrack('track-a', [makeClip(0, 10, 'clip-a')]);
    mountProvider(adapter, [trackA]);
    await waitFor(() => expect(probe.isReady).toBe(true));

    // Bounded play (selection/annotation style): start 0, duration 1.5s.
    await act(async () => {
      await probe.play(0, 1.5);
    });
    expect(probe.isPlaying).toBe(true);

    // Simulate the adapter's completion callback firing WITHOUT the adapter
    // clock ever reaching the bound — the rAF loop's own
    // `time >= playbackEndTimeRef` check can never observe this on its own,
    // which is exactly the #608 race (Tone's scheduleOnce fires ~lookAhead
    // before Transport.seconds visibly reaches the bound).
    await act(async () => {
      adapter.triggerPlaybackEnded();
      await flushEngineMicrotask();
    });

    await waitFor(() => expect(probe.isPlaying).toBe(false));
    // The adapter clock never advanced past the bound — proves this stop was
    // NOT caught by the rAF loop's own end-time detection.
    expect(adapter.getCurrentTime()).toBeLessThan(1.5);
  });

  it('returns a resumed annotation play to the annotation start when the engine ends it (#851)', async () => {
    const adapter = createFakeAdapter();
    const z = { id: 'z', start: 0.5, end: 1.5, lines: ['z'] };
    mountProvider(
      adapter,
      [makeTrack('track-a', [makeClip(0, 10, 'clip-a')])],
      createAnnotationStore([z])
    );
    await waitFor(() => expect(probe.isReady).toBe(true));
    await act(async () => {
      probe.playAnnotation(z);
      await flushEngineMicrotask();
    });
    act(() => adapter.setNow(1));
    act(() => probe.pause());
    // Resumed: still the play of z, now from 1 s. The engine ends it, and
    // rewinds to 1 s, where ITS play began.
    await act(async () => {
      await probe.play();
    });
    expect(probe.isPlaying).toBe(true);
    await act(async () => {
      adapter.triggerPlaybackEnded();
      await flushEngineMicrotask();
    });
    await waitFor(() => expect(probe.isPlaying).toBe(false));
    // Where the play began, as the frame loop's end puts it.
    expect(probe.currentTime).toBe(0.5);
    expect(adapter.getCurrentTime()).toBe(0.5);
  });

  it('a restart whose engine stop throws ends as a refused play, and the mirror listens again', async () => {
    const adapter = createFakeAdapter();
    mountProvider(adapter, [makeTrack('track-a', [makeClip(0, 10, 'clip-a')])]);
    await waitFor(() => expect(probe.isReady).toBe(true));
    await act(async () => {
      await probe.play(0);
    });
    expect(probe.isPlaying).toBe(true);

    adapter.failNextStop();
    const stop = vi.spyOn(adapter, 'stop');
    await act(async () => {
      await probe.play(1);
    });
    // Once more after the one that threw, which may have left it playing.
    expect(stop).toHaveBeenCalledTimes(2);
    expect(probe.isPlaying).toBe(false);
    expect(probe.currentTime).toBe(1);
    expect(console.warn).toHaveBeenCalledWith(
      '[waveform-playlist] Playback failed to start:',
      expect.any(Error)
    );

    // Stop reaches the mirror, which moves the engine to where the refused
    // play began (the engine's own play began at 0).
    act(() => probe.stop());
    expect(probe.currentTime).toBe(1);
    expect(adapter.getCurrentTime()).toBe(1);
  });

  it("a refused play is reported through onPlayRefused with the engine's error, and not through onError", async () => {
    const adapter = createFakeAdapter();
    const refusal = new Error('no audio');
    adapter.play = () => {
      throw refusal;
    };
    const onPlayRefused = vi.fn();
    const onError = vi.fn();
    mountProvider(adapter, [makeTrack('track-a', [makeClip(0, 10, 'clip-a')])], undefined, {
      onError,
      onPlayRefused,
    });
    await waitFor(() => expect(probe.isReady).toBe(true));
    await act(async () => {
      await probe.play(1);
    });
    expect(onPlayRefused).toHaveBeenCalledTimes(1);
    expect(onPlayRefused).toHaveBeenCalledWith(refusal);
    expect(onError).not.toHaveBeenCalled();
    expect(probe.isPlaying).toBe(false);
  });

  it('a play retried from inside onPlayRefused starts: the refused restart has already ended', async () => {
    const adapter = createFakeAdapter();
    const accept = adapter.play.bind(adapter);
    let refuseNext = false;
    adapter.play = (...args: Parameters<FakeAdapter['play']>) => {
      if (refuseNext) {
        refuseNext = false;
        throw new Error('no audio');
      }
      return accept(...args);
    };
    let retried: Promise<void> | null = null;
    const onPlayRefused = vi.fn(() => {
      retried = probe.play(3);
    });
    mountProvider(adapter, [makeTrack('track-a', [makeClip(0, 10, 'clip-a')])], undefined, {
      onPlayRefused,
    });
    await waitFor(() => expect(probe.isReady).toBe(true));
    await act(async () => {
      await probe.play(0);
    });
    expect(probe.isPlaying).toBe(true);
    refuseNext = true;
    await act(async () => {
      await probe.play(2);
      await retried;
    });
    expect(onPlayRefused).toHaveBeenCalledTimes(1);
    expect(probe.isPlaying).toBe(true);
    // The engine plays from the retry's start (the rendered cursor follows
    // with the frame loop, which does not run here).
    expect(adapter.getCurrentTime()).toBe(3);
  });

  it('a refused value that has no text reaches onPlayRefused as an Error, and play() resolves', async () => {
    const adapter = createFakeAdapter();
    adapter.play = () => {
      throw Object.create(null);
    };
    const onPlayRefused = vi.fn();
    mountProvider(adapter, [makeTrack('track-a', [makeClip(0, 10, 'clip-a')])], undefined, {
      onPlayRefused,
    });
    await waitFor(() => expect(probe.isReady).toBe(true));
    await act(async () => {
      await probe.play(1);
    });
    expect(onPlayRefused).toHaveBeenCalledTimes(1);
    expect((onPlayRefused.mock.calls[0][0] as Error).message).toBe('Playback was refused');
  });

  it('a restart whose engine seek throws ends as a refused play: play() and setSelection', async () => {
    const adapter = createFakeAdapter();
    const onPlayRefused = vi.fn();
    mountProvider(adapter, [makeTrack('track-a', [makeClip(0, 10, 'clip-a')])], undefined, {
      onPlayRefused,
    });
    await waitFor(() => expect(probe.isReady).toBe(true));
    await act(async () => {
      await probe.play(0);
    });
    adapter.failSeekTo(2);
    await act(async () => {
      await probe.play(2);
    });
    expect(probe.isPlaying).toBe(false);
    expect(probe.currentTime).toBe(2);
    expect(onPlayRefused).toHaveBeenCalledTimes(1);
    expect((onPlayRefused.mock.calls[0][0] as Error).message).toBe('seek refused');

    await act(async () => {
      await probe.play(0);
    });
    adapter.failSeekTo(4);
    act(() => probe.setSelection(4, 5));
    expect(probe.isPlaying).toBe(false);
    expect(onPlayRefused).toHaveBeenCalledTimes(2);
  });

  it('a refused restart (its engine stop throws) is reported through onPlayRefused', async () => {
    const adapter = createFakeAdapter();
    const onPlayRefused = vi.fn();
    mountProvider(adapter, [makeTrack('track-a', [makeClip(0, 10, 'clip-a')])], undefined, {
      onPlayRefused,
    });
    await waitFor(() => expect(probe.isReady).toBe(true));
    await act(async () => {
      await probe.play(0);
    });
    adapter.failNextStop();
    act(() => probe.setSelection(2, 3));
    expect(onPlayRefused).toHaveBeenCalledTimes(1);
    expect(onPlayRefused.mock.calls[0][0]).toBeInstanceOf(Error);
    expect((onPlayRefused.mock.calls[0][0] as Error).message).toBe('stop refused');
  });

  it('a new onPlayRefused identity is the one called', async () => {
    const adapter = createFakeAdapter();
    adapter.play = () => {
      throw new Error('no audio');
    };
    const tracks = [makeTrack('track-a', [makeClip(0, 10, 'clip-a')])];
    const tree = (onPlayRefused: (error: Error) => void) => (
      <TestProvider
        tracks={tracks}
        sampleRate={SAMPLE_RATE}
        createAdapter={() => adapter}
        onPlayRefused={onPlayRefused}
      >
        <ProbeChild />
      </TestProvider>
    );
    const first = vi.fn();
    const second = vi.fn();
    const view = render(tree(first));
    await waitFor(() => expect(probe.isReady).toBe(true));
    view.rerender(tree(second));
    await act(async () => {
      await probe.play(1);
    });
    expect(second).toHaveBeenCalledTimes(1);
    expect(first).not.toHaveBeenCalled();
  });

  it('an onPlayRefused that throws does not undo the end of a refused play', async () => {
    const adapter = createFakeAdapter();
    adapter.play = () => {
      throw new Error('no audio');
    };
    const onPlayRefused = vi.fn(() => {
      throw new Error('app bug');
    });
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    mountProvider(adapter, [makeTrack('track-a', [makeClip(0, 10, 'clip-a')])], undefined, {
      onPlayRefused,
    });
    await waitFor(() => expect(probe.isReady).toBe(true));
    await act(async () => {
      await probe.play(1);
    });
    expect(probe.isPlaying).toBe(false);
    expect(probe.currentTime).toBe(1);
    expect(consoleError).toHaveBeenCalledWith(
      '[waveform-playlist] The onPlayRefused callback threw:',
      expect.objectContaining({ message: 'app bug' })
    );
  });

  it('a selection made while playing whose engine stop throws ends as a refused play', async () => {
    const adapter = createFakeAdapter();
    mountProvider(adapter, [makeTrack('track-a', [makeClip(0, 10, 'clip-a')])]);
    await waitFor(() => expect(probe.isReady).toBe(true));
    await act(async () => {
      await probe.play(0);
    });
    const play = vi.spyOn(adapter, 'play');
    adapter.failNextStop();
    act(() => probe.setSelection(2, 3));
    // Refused: the engine is not started again.
    expect(play).not.toHaveBeenCalled();
    expect(probe.isPlaying).toBe(false);
    expect(probe.currentTime).toBe(2);
    // Stop returns to the refused selection play's start, not the replaced play's.
    act(() => probe.stop());
    expect(probe.currentTime).toBe(2);
    expect(adapter.getCurrentTime()).toBe(2);
  });

  it('does not wedge isPlaying=false when a provider-initiated restart races the mirror', async () => {
    // Guards the suppression fix: setSelection() while playing calls
    // engine.stop() + seek() + play() as an implementation detail. The stop()
    // call fires the same engine 'stop' event the mirror listens to — an
    // unguarded mirror would flip isPlaying to false with nothing here to set
    // it back to true (isPlaying was already true on entry).
    const adapter = createFakeAdapter();
    const trackA = makeTrack('track-a', [makeClip(0, 10, 'clip-a')]);
    mountProvider(adapter, [trackA]);
    await waitFor(() => expect(probe.isReady).toBe(true));

    await act(async () => {
      await probe.play(0);
    });
    expect(probe.isPlaying).toBe(true);

    await act(async () => {
      probe.setSelection(1, 3);
    });

    expect(probe.isPlaying).toBe(true);
  });
});
