// @vitest-environment jsdom
//
// #827: the smaller provider defects the #703 closing audit found.
//
// - `engine.play` that throws during a RESTART (a seek or an annotation
//   click while playing) left React's `isPlaying` at true, with the engine
//   and the animation loop stopped: the UI showed a playing state for audio
//   that was not playing.
// - `seekTo(NaN)` put NaN into the time refs, into the state and into the
//   engine: NaN is not a position, it is ignored; Infinity is the end.
//   `setPlaybackRate(NaN)` put NaN into the speed: the player's audio element
//   refuses it now (#1185), and the speed shown is the one that plays.
//   The fake refuses what is not finite, as every element did in our runs.
import './jsdom-polyfills'; // must be first — sets globals the import graph needs
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, act, waitFor, cleanup } from '@testing-library/react';
import React from 'react';
import WaveformData from 'waveform-data';

if (typeof globalThis.requestAnimationFrame === 'undefined') {
  globalThis.requestAnimationFrame = (cb: FrameRequestCallback) =>
    setTimeout(() => cb(performance.now()), 16) as unknown as number;
  globalThis.cancelAnimationFrame = (id: number) => clearTimeout(id);
}

const mediaElement = vi.hoisted(() => ({
  // While set, a new player waits for it (a test that needs no player yet).
  gate: null as Promise<void> | null,
  created: [] as Array<{
    builtAt: number;
    setPlaybackRate: ReturnType<typeof vi.fn>;
    seekTo: ReturnType<typeof vi.fn>;
    play: ReturnType<typeof vi.fn>;
  }>,
}));

// Stands in for the bundled engine: no `createPlayout` is passed below, so the
// provider asks this module for a player, built at the speed it reads then.
vi.mock('../playout/resolveMediaElementPlayout', () => ({
  resolveMediaElementPlayout: async (options: { playbackRate?: () => number }) => {
    if (mediaElement.gate) await mediaElement.gate;
    const builtAt = options.playbackRate?.() ?? 1;
    const fake = {
      builtAt,
      rate: Number.isFinite(builtAt) ? builtAt : 1,
      get playbackRate() {
        return fake.rate;
      },
      addTrack: vi.fn(),
      getTrack: () => undefined,
      setOnPlaybackComplete() {},
      on() {},
      off() {},
      play: vi.fn(),
      pause: vi.fn(),
      stop: vi.fn(),
      seekTo: vi.fn(),
      setPlaybackRate: vi.fn((rate: number) => {
        if (Number.isFinite(rate)) fake.rate = rate;
      }),
      getCurrentTime: () => 0,
      dispose: vi.fn(),
    };
    mediaElement.created.push(fake);
    return fake;
  },
}));

import { MediaElementProvider } from '../MediaElementProvider';
import { createAnnotationStore } from '@waveform-playlist/core';
import { resetPlaybackRateWarnings } from '../utils/playbackRateProp';
import {
  usePlaybackControls,
  useActiveAnnotation,
  useCurrentTime,
  useIsPlaying,
  useTimeline,
} from '../contexts/providerContexts';
import { usePlaybackRate } from '../contexts/mediaElementContexts';
import {
  TestProvider,
  recordingAdapter,
  testArrangement,
  type RecordingAdapter,
} from './helpers/arrangementProvider';
import { clip, track } from './helpers/engineHarness';

const LENGTH = 800;
const waveformData = WaveformData.create({
  version: 2,
  channels: 1,
  sample_rate: 44100,
  samples_per_pixel: 441,
  bits: 8,
  length: LENGTH,
  data: Array.from({ length: LENGTH * 2 }, (_, i) => (i % 2 === 0 ? -10 : 10)),
});
const TRACK = { source: 'test.mp3', waveformData, name: 'Test' };

afterEach(async () => {
  await act(async () => {
    cleanup();
  });
  mediaElement.created.length = 0;
  mediaElement.gate = null;
  vi.restoreAllMocks();
});

describe('the MediaElement provider and a NaN time or speed', () => {
  interface MediaProbe {
    controls: ReturnType<typeof usePlaybackControls>;
    currentTime: number;
    rate: ReturnType<typeof usePlaybackRate>;
  }

  let probe: MediaProbe;
  const Probe: React.FC = () => {
    probe = {
      controls: usePlaybackControls(),
      currentTime: useCurrentTime().currentTime,
      rate: usePlaybackRate(),
    };
    return null;
  };

  const ui = () => (
    <MediaElementProvider track={TRACK}>
      <Probe />
    </MediaElementProvider>
  );

  it('a seek to NaN leaves the time alone', async () => {
    render(ui());
    await waitFor(() => expect(mediaElement.created[0]?.seekTo).toBeDefined());
    act(() => probe.controls.seekTo(2));
    expect(probe.currentTime).toBe(2);

    act(() => probe.controls.seekTo(NaN));
    expect(probe.currentTime).toBe(2);
    expect(mediaElement.created[0].seekTo).toHaveBeenLastCalledWith(2);
  });

  it('a speed of NaN leaves the speed alone', async () => {
    render(ui());
    await waitFor(() => expect(mediaElement.created[0]?.setPlaybackRate).toBeDefined());
    act(() => probe.rate.setPlaybackRate(1.5));
    expect(probe.rate.playbackRate).toBe(1.5);

    act(() => probe.rate.setPlaybackRate(NaN));
    expect(probe.rate.playbackRate).toBe(1.5);
    // Not a number: the player is not told, as `<daw-player>`'s setPlaybackRate().
    expect(mediaElement.created[0].setPlaybackRate).toHaveBeenLastCalledWith(1.5);
  });

  it("reads a speed given as text by HTML's float rules, and keeps the speed for other text", async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    render(ui());
    await waitFor(() => expect(mediaElement.created[0]?.setPlaybackRate).toBeDefined());
    act(() => probe.rate.setPlaybackRate('1.5' as unknown as number));
    expect(probe.rate.playbackRate).toBe(1.5);
    expect(mediaElement.created[0].setPlaybackRate).toHaveBeenLastCalledWith(1.5);
    act(() => probe.rate.setPlaybackRate('abc' as unknown as number));
    act(() => probe.rate.setPlaybackRate('' as unknown as number));
    expect(probe.rate.playbackRate).toBe(1.5);
    expect(mediaElement.created[0].setPlaybackRate).toHaveBeenCalledTimes(1);
  });

  it('a speed that is not finite, before there is a player, is ignored with a warning', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    let release!: () => void;
    mediaElement.gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    render(ui());
    expect(mediaElement.created).toHaveLength(0);
    act(() => probe.rate.setPlaybackRate(Infinity));
    expect(probe.rate.playbackRate).toBe(1);
    expect(warn.mock.calls.some(([m]) => String(m).includes('setPlaybackRate(Infinity)'))).toBe(
      true
    );
    mediaElement.gate = null;
    await act(async () => release());
    await waitFor(() => expect(mediaElement.created[0]?.setPlaybackRate).toBeDefined());
    expect(probe.rate.playbackRate).toBe(1);
    warn.mockRestore();
  });

  it('a speed chosen while the player loads is the one it is built at', async () => {
    let release!: () => void;
    mediaElement.gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    render(ui());
    act(() => probe.rate.setPlaybackRate(1.5));
    mediaElement.gate = null;
    await act(async () => release());
    await waitFor(() => expect(mediaElement.created[0]?.setPlaybackRate).toBeDefined());
    expect(mediaElement.created[0].builtAt).toBe(1.5);
    expect(mediaElement.created[0].setPlaybackRate).not.toHaveBeenCalled();
    expect(probe.rate.playbackRate).toBe(1.5);
  });

  it('a seek to Infinity still means the end of the audio', async () => {
    // Under this provider Infinity is a position (the end of the audio), not a
    // broken number: it is clamped to the duration, not ignored. The WebAudio
    // provider, whose timeline has no end, ignores it (#851).
    render(ui());
    await waitFor(() => expect(mediaElement.created[0]?.seekTo).toBeDefined());

    act(() => probe.controls.seekTo(Infinity));
    expect(probe.currentTime).toBe(waveformData.duration);
    expect(mediaElement.created[0].seekTo).toHaveBeenLastCalledWith(waveformData.duration);
  });
  it('a time or speed that does not convert to a number is ignored, as NaN is (#954)', async () => {
    render(ui());
    await waitFor(() => expect(mediaElement.created[0]?.seekTo).toBeDefined());
    act(() => probe.controls.seekTo(2));
    act(() => probe.rate.setPlaybackRate(1.5));

    // Plain JavaScript can pass what the types refuse.
    act(() => probe.controls.seekTo(undefined as unknown as number));
    act(() => probe.rate.setPlaybackRate(undefined as unknown as number));
    expect(probe.currentTime).toBe(2);
    expect(probe.rate.playbackRate).toBe(1.5);
    expect(mediaElement.created[0].seekTo).toHaveBeenLastCalledWith(2);
  });

  it('a play from a time that is not a finite number, or to a NaN end, plays nothing (#954)', async () => {
    render(ui());
    await waitFor(() => expect(mediaElement.created[0]?.play).toBeDefined());
    act(() => probe.controls.seekTo(2));
    await act(async () => {
      await probe.controls.play(Number.NaN);
      await probe.controls.play(Infinity);
      await probe.controls.play(1, Number.NaN);
    });
    expect(mediaElement.created[0].play).not.toHaveBeenCalled();
    expect(probe.currentTime).toBe(2);
  });
});

describe('the playbackRate prop of the MediaElement provider (#954)', () => {
  let rate: ReturnType<typeof usePlaybackRate>;
  const Probe: React.FC = () => {
    rate = usePlaybackRate();
    return null;
  };
  const mount = (playbackRate: unknown) =>
    render(
      <MediaElementProvider track={TRACK} playbackRate={playbackRate as number}>
        <Probe />
      </MediaElementProvider>
    );

  it('plays at 1, with one warning, when it is not a finite number', () => {
    for (const given of [Number.NaN, Infinity, 'abc', '']) {
      resetPlaybackRateWarnings();
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const view = mount(given);
      // The provider reads the prop on every render: one warning all the same.
      view.rerender(
        <MediaElementProvider track={TRACK} playbackRate={given as number}>
          <Probe />
        </MediaElementProvider>
      );
      expect(rate.playbackRate, String(given)).toBe(1);
      expect(
        warn.mock.calls.filter(([m]) => String(m).includes('playbackRate')),
        String(given)
      ).toHaveLength(1);
      cleanup();
      warn.mockRestore();
    }
  });

  it("reads text by HTML's float rules, as <daw-player playback-rate> does, without a warning", () => {
    for (const [given, expected] of [
      ['1.5', 1.5],
      ['0.75x', 0.75],
    ] as const) {
      resetPlaybackRateWarnings();
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      mount(given);
      expect(rate.playbackRate, given).toBe(expected);
      expect(warn.mock.calls.filter(([m]) => String(m).includes('playbackRate'))).toHaveLength(0);
      cleanup();
      warn.mockRestore();
    }
  });

  it('is the default without a warning when it is not given, and used as given when valid', () => {
    resetPlaybackRateWarnings();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    mount(null);
    expect(rate.playbackRate).toBe(1);
    cleanup();
    mount(2.5);
    expect(rate.playbackRate).toBe(2.5);
    cleanup();
    // 0 and below are handed on: the audio element decides (#1185).
    mount(0);
    expect(rate.playbackRate).toBe(0);
    cleanup();
    mount('-1');
    expect(rate.playbackRate).toBe(-1);
    expect(warn.mock.calls.filter(([m]) => String(m).includes('playbackRate'))).toHaveLength(0);
  });
});

describe('the WebAudio provider and a play that throws during a restart', () => {
  interface WebAudioProbe {
    isPlaying: boolean;
    isReady: boolean;
    currentTime: number;
    playingAnnotationId: string | null;
    controls: ReturnType<typeof usePlaybackControls>;
  }

  let probe: WebAudioProbe;
  const Probe: React.FC = () => {
    probe = {
      isPlaying: useIsPlaying().isPlaying,
      isReady: useTimeline().isReady,
      currentTime: useCurrentTime().currentTime,
      playingAnnotationId: useActiveAnnotation().playingAnnotationId,
      controls: usePlaybackControls(),
    };
    return null;
  };

  /** An adapter that plays once and then refuses: every restart throws. */
  const playsOnce = () => {
    let plays = 0;
    const adapter = recordingAdapter();
    const play = adapter.play;
    const failing: RecordingAdapter = {
      ...adapter,
      play: (...args: unknown[]) => {
        plays += 1;
        if (plays > 1) throw new Error('the engine refused to play');
        (play as (...a: unknown[]) => void)(...args);
      },
    };
    return () => failing;
  };

  async function mountPlaying() {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const annotationStore = createAnnotationStore([
      { id: 'z', start: 0.5, end: 1.5, lines: ['z'] },
    ]);
    render(
      <TestProvider
        arrangement={testArrangement([track('t1', [clip('c1', 0, 2)])])}
        sampleRate={48000}
        createAdapter={playsOnce()}
        annotationStore={annotationStore}
      >
        <Probe />
      </TestProvider>
    );
    await waitFor(() => expect(probe.isReady).toBe(true));
    await act(async () => {
      await probe.controls.play(0);
    });
    expect(probe.isPlaying).toBe(true);
    return warn;
  }

  it('a play from a time that is not a finite number, or to a NaN end, plays nothing; a seek to one is ignored (#954)', async () => {
    const adapter = recordingAdapter();
    render(
      <TestProvider
        arrangement={testArrangement([track('t1', [clip('c1', 0, 2)])])}
        sampleRate={48000}
        createAdapter={() => adapter}
      >
        <Probe />
      </TestProvider>
    );
    await waitFor(() => expect(probe.isReady).toBe(true));
    act(() => probe.controls.seekTo(1));
    act(() => probe.controls.seekTo(undefined as unknown as number));
    expect(probe.currentTime).toBe(1);
    await act(async () => {
      await probe.controls.play(Number.NaN);
      await probe.controls.play(Infinity);
      await probe.controls.play(0, Number.NaN);
    });
    expect(adapter.count('play')).toBe(0);
    expect(probe.isPlaying).toBe(false);
    expect(probe.currentTime).toBe(1);
  });

  it('a selection made while playing whose restart the engine refuses ends playback at the selection start (#870)', async () => {
    const warn = await mountPlaying();
    await act(async () => {
      probe.controls.setSelection(1, 1.5);
    });
    expect(probe.isPlaying).toBe(false);
    expect(probe.currentTime).toBe(1);
    expect(warn).toHaveBeenCalledWith(
      '[waveform-playlist] Playback failed to start:',
      expect.any(Error)
    );
  });

  it('after a refused restart, a second seek in the same tick only moves the cursor (#870)', async () => {
    const warn = await mountPlaying();
    await act(async () => {
      probe.controls.seekTo(1);
      // isPlaying has not rendered false yet: the provider must already know
      // nothing plays, or this seek asks the engine to play again.
      probe.controls.seekTo(1.2);
      await Promise.resolve();
    });
    const refusals = warn.mock.calls.filter(
      (call) => call[0] === '[waveform-playlist] Playback failed to start:'
    );
    expect(refusals).toHaveLength(1);
    expect(probe.isPlaying).toBe(false);
    expect(probe.currentTime).toBe(1.2);
  });

  it('a refused restart while an annotation plays leaves no annotation playing (#870)', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    render(
      <TestProvider
        arrangement={testArrangement([track('t1', [clip('c1', 0, 2)])])}
        sampleRate={48000}
        createAdapter={playsOnce()}
        annotationStore={createAnnotationStore([{ id: 'z', start: 0.5, end: 1.5, lines: ['z'] }])}
      >
        <Probe />
      </TestProvider>
    );
    await waitFor(() => expect(probe.isReady).toBe(true));
    await act(async () => {
      probe.controls.playAnnotation({ id: 'z', start: 0.5, end: 1.5, lines: ['z'] });
      await Promise.resolve();
    });
    await waitFor(() => expect(probe.playingAnnotationId).toBe('z'));
    // The restart a seek makes is refused.
    await act(async () => {
      probe.controls.seekTo(1);
      await Promise.resolve();
    });
    expect(probe.isPlaying).toBe(false);
    expect(probe.playingAnnotationId).toBeNull();
  });

  it('a refused restart of an annotation play leaves the cursor at its start and no annotation playing (#870)', async () => {
    await mountPlaying();
    await act(async () => {
      probe.controls.playAnnotation({ id: 'z', start: 0.5, end: 1.5, lines: ['z'] });
      await Promise.resolve();
    });
    expect(probe.isPlaying).toBe(false);
    expect(probe.currentTime).toBe(0.5);
    expect(probe.playingAnnotationId).toBeNull();
  });

  it('isPlaying goes back to false when the engine refuses to play', async () => {
    // The adapter plays once and then refuses: the restart (a seek while
    // playing) throws inside the engine, which re-throws it to the provider.
    let plays = 0;
    const createAdapter = () => {
      const adapter = recordingAdapter();
      const play = adapter.play;
      const failing: RecordingAdapter = {
        ...adapter,
        play: (...args: unknown[]) => {
          plays += 1;
          if (plays > 1) throw new Error('the engine refused to play');
          (play as (...a: unknown[]) => void)(...args);
        },
      };
      return failing;
    };

    const arrangement = testArrangement([track('t1', [clip('c1', 0, 2)])]);
    render(
      <TestProvider arrangement={arrangement} sampleRate={48000} createAdapter={createAdapter}>
        <Probe />
      </TestProvider>
    );
    await waitFor(() => expect(probe.isReady).toBe(true));

    await act(async () => {
      await probe.controls.play(0);
    });
    expect(probe.isPlaying).toBe(true);

    // The restart: a seek while playing. The engine throws, so the play
    // never starts, but the provider had already said it was playing.
    await act(async () => {
      await probe.controls.seekTo(1);
    });

    expect(probe.isPlaying).toBe(false);
  });
});
