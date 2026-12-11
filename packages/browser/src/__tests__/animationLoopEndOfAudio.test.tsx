// @vitest-environment jsdom
//
// End-of-audio playback in the WebAudioProvider animation loop. The
// timeline has no end (#851, as dawcore's <daw-editor>):
//
// 1. Playback does not stop at the end of the audio: the transport rolls
//    until an explicit stop or pause, on an empty timeline too.
// 2. A recording session changes nothing about that: its end does not stop
//    playback either.
// 3. setRecordingActive(active, recordingTrackId) marks the track in the
//    arrangement as the take's track (#843), which plays it muted (punch-in
//    replaces its overlapped content — the doomed material must not play
//    under the take); on release the track plays with its own mute again.
// 4. Explicit ends still stop: selection playback passes a playDuration and
//    stops at its end.
//
// The provider is mounted with an injected fake adapter (createAdapter) whose
// clock the test controls directly — no Tone.js, no real audio.
import './jsdom-polyfills'; // must be first — sets globals the import graph needs
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, act, waitFor, cleanup } from '@testing-library/react';
import React from 'react';
import { TestProvider } from './helpers/arrangementProvider';
import {
  usePlaybackControls,
  useEditorControls,
  useTimeline,
  useIsPlaying,
  useCurrentTime,
} from '../contexts/providerContexts';
import type { ClipTrack, AudioClip } from '@waveform-playlist/core';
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

function makeTrack(id: string, clips: AudioClip[], muted = false): ClipTrack {
  return {
    kind: 'audio',
    id,
    name: id,
    clips,
    muted,
    soloed: false,
    volume: 1,
    pan: 0,
  } satisfies ClipTrack;
}

interface FakeAdapter extends PlayoutAdapter {
  setNow(seconds: number): void;
  muteCalls: Array<{ trackId: string; muted: boolean }>;
}

function createFakeAdapter(): FakeAdapter {
  let now = 0;
  const muteCalls: Array<{ trackId: string; muted: boolean }> = [];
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
    stop() {},
    seek(time: number) {
      now = time;
    },
    getCurrentTime: () => now,
    isPlaying: () => false,
    setMasterVolume() {},
    setTrackVolume() {},
    setTrackMute(trackId: string, muted: boolean) {
      muteCalls.push({ trackId, muted });
    },
    setTrackSolo() {},
    setTrackPan() {},
    setLoop() {},
    dispose() {},
    setNow(seconds: number) {
      now = seconds;
    },
    muteCalls,
  };
}

interface Probe {
  isPlaying: boolean;
  isReady: boolean;
  currentTime: number;
  play: (startTime?: number, playDuration?: number) => Promise<void>;
  setRecordingActive: (active: boolean, recordingTrackId?: string | null) => void;
}

let probe: Probe;

const ProbeChild: React.FC = () => {
  const { isPlaying } = useIsPlaying();
  const { play } = usePlaybackControls();
  const { setRecordingActive } = useEditorControls();
  const { isReady } = useTimeline();
  const { currentTime } = useCurrentTime();
  probe = {
    isPlaying,
    isReady,
    currentTime,
    play,
    setRecordingActive,
  };
  return null;
};

function mountProvider(adapter: FakeAdapter, tracks: ClipTrack[]) {
  return render(
    <TestProvider tracks={tracks} sampleRate={SAMPLE_RATE} createAdapter={() => adapter}>
      <ProbeChild />
    </TestProvider>
  );
}

const settle = (ms = 120) => new Promise<void>((resolve) => setTimeout(resolve, ms));

describe('no stop at the end of the audio (#851)', () => {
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

  it('rolls past the end of the audio until an explicit stop', async () => {
    const adapter = createFakeAdapter();
    const trackA = makeTrack('track-a', [makeClip(0, 2, 'clip-a')]);
    mountProvider(adapter, [trackA]);
    await waitFor(() => expect(probe.isReady).toBe(true));

    await act(async () => {
      await probe.play(0);
    });
    await act(async () => {
      adapter.setNow(30);
      await settle();
    });
    expect(probe.isPlaying).toBe(true);
  });

  it('rolls on an empty timeline (duration 0)', async () => {
    const adapter = createFakeAdapter();
    mountProvider(adapter, [makeTrack('track-a', [])]);
    await waitFor(() => expect(probe.isReady).toBe(true));

    await act(async () => {
      await probe.play(0);
    });
    await act(async () => {
      adapter.setNow(5);
      await settle();
    });
    expect(probe.isPlaying).toBe(true);
  });

  it('the end of a recording session past the audio does not stop playback', async () => {
    const adapter = createFakeAdapter();
    const trackA = makeTrack('track-a', [makeClip(0, 2, 'clip-a')]);
    mountProvider(adapter, [trackA]);
    await waitFor(() => expect(probe.isReady).toBe(true));

    await act(async () => {
      probe.setRecordingActive(true, 'track-a');
      await probe.play(0);
    });
    await act(async () => {
      adapter.setNow(5);
      await settle();
    });
    await act(async () => {
      probe.setRecordingActive(false);
      await settle();
    });
    expect(probe.isPlaying).toBe(true);
  });

  it('still stops at an explicit playDuration end (selection playback)', async () => {
    const adapter = createFakeAdapter();
    const trackA = makeTrack('track-a', [makeClip(0, 10, 'clip-a')]);
    mountProvider(adapter, [trackA]);
    await waitFor(() => expect(probe.isReady).toBe(true));

    await act(async () => {
      await probe.play(0, 1.5);
    });
    expect(probe.isPlaying).toBe(true);

    await act(async () => {
      adapter.setNow(1.6);
    });
    await waitFor(() => expect(probe.isPlaying).toBe(false));
  });

  it('a play with a length that ends by itself returns the cursor to its start', async () => {
    const adapter = createFakeAdapter();
    const trackA = makeTrack('track-a', [makeClip(0, 10, 'clip-a')]);
    mountProvider(adapter, [trackA]);
    await waitFor(() => expect(probe.isReady).toBe(true));

    await act(async () => {
      await probe.play(2, 1.5);
    });
    await act(async () => {
      adapter.setNow(3.6);
    });
    await waitFor(() => expect(probe.isPlaying).toBe(false));
    // As the selection and an annotation do, and as the engine's own stop
    // does: not at the end of the play.
    expect(probe.currentTime).toBe(2);
  });
});

describe("setRecordingActive mutes the take's track", () => {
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

  it("mutes the take's track for the session and restores it on release", async () => {
    const adapter = createFakeAdapter();
    const trackA = makeTrack('track-a', [makeClip(0, 2, 'clip-a')]);
    const trackB = makeTrack('track-b', [makeClip(0, 2, 'clip-b')]);
    mountProvider(adapter, [trackA, trackB]);
    await waitFor(() => expect(probe.isReady).toBe(true));

    await act(async () => {
      probe.setRecordingActive(true, 'track-a');
    });
    expect(adapter.muteCalls).toContainEqual({ trackId: 'track-a', muted: true });
    // only the take's track is touched
    expect(adapter.muteCalls.some((c) => c.trackId === 'track-b')).toBe(false);

    adapter.muteCalls.length = 0;
    await act(async () => {
      probe.setRecordingActive(false);
    });
    expect(adapter.muteCalls).toContainEqual({ trackId: 'track-a', muted: false });
  });

  it('is idempotent while active (eager consumer call + prop-driven sync)', async () => {
    const adapter = createFakeAdapter();
    const trackA = makeTrack('track-a', [makeClip(0, 2, 'clip-a')]);
    mountProvider(adapter, [trackA]);
    await waitFor(() => expect(probe.isReady).toBe(true));

    await act(async () => {
      probe.setRecordingActive(true, 'track-a');
      probe.setRecordingActive(true, 'track-a');
    });
    expect(adapter.muteCalls.filter((c) => c.trackId === 'track-a')).toHaveLength(1);
  });

  it("restores a previously-muted take's track to muted, not unmuted", async () => {
    const adapter = createFakeAdapter();
    const trackA = makeTrack('track-a', [makeClip(0, 2, 'clip-a')], /* muted */ true);
    mountProvider(adapter, [trackA]);
    await waitFor(() => expect(probe.isReady).toBe(true));

    await act(async () => {
      probe.setRecordingActive(true, 'track-a');
    });
    adapter.muteCalls.length = 0;
    await act(async () => {
      probe.setRecordingActive(false);
    });
    // release: the track plays with its own mute again, still muted.
    // Rule (#843): the end of the take sends the mute the track now plays with, its
    // own (`true`); the mute in the mix was never written. Before, the
    // provider wrote the mute from before the session back with the setter.
    // What matters is that it is never unmuted.
    expect(adapter.muteCalls).toEqual([{ trackId: 'track-a', muted: true }]);
  });

  it('activation without a trackId does not touch any track mute', async () => {
    const adapter = createFakeAdapter();
    const trackA = makeTrack('track-a', [makeClip(0, 2, 'clip-a')]);
    mountProvider(adapter, [trackA]);
    await waitFor(() => expect(probe.isReady).toBe(true));

    await act(async () => {
      probe.setRecordingActive(true);
      probe.setRecordingActive(false);
    });
    expect(adapter.muteCalls).toHaveLength(0);
  });
});
