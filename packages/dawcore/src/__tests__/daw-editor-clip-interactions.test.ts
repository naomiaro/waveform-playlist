import { describe, it, expect, vi } from 'vitest';
import { splitAtPlayhead } from '../interactions/split-handler';
import type { SplitHost } from '../interactions/split-handler';
import type { AudioClip, ClipTrack } from '@waveform-playlist/core';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** A clip from sample counts at 48000, as the tests below count. */
function makeClip(id: string, startSample: number, durationSamples: number): AudioClip {
  return {
    id,
    start: startSample / 48000,
    duration: durationSamples / 48000,
    offset: 0,
    name: 'test-clip',
    gain: 1,
    fadeIn: 0,
    fadeOut: 0,
    fadeType: 'linear',
    sourceDuration: durationSamples / 48000,
  } as unknown as AudioClip;
}

function makeTrack(id: string, clips: AudioClip[]): ClipTrack {
  return {
    id,
    clips,
    gain: 1,
    stereoPan: 0,
    volume: 1,
    pan: 0,
    muted: false,
    soloed: false,
    name: 'test-track',
  } as unknown as ClipTrack;
}

function createMockHost(overrides: Partial<SplitHost> = {}): SplitHost & { events: CustomEvent[] } {
  const events: CustomEvent[] = [];

  const host: SplitHost & { events: CustomEvent[] } = {
    selectedTrackId: 'track-1',
    currentTime: 0,
    isPlaying: false,
    engine: null,
    stop: vi.fn(),
    play: vi.fn(),
    dispatchEvent: vi.fn((event: Event) => {
      events.push(event as CustomEvent);
      return true;
    }),
    events,
    ...overrides,
  };

  return host;
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('splitAtPlayhead', () => {
  describe('guard conditions', () => {
    it('returns false when engine is null', () => {
      const host = createMockHost({ engine: null });
      expect(splitAtPlayhead(host)).toBe(false);
    });

    it('returns false when selectedTrackId is null', () => {
      const track = makeTrack('track-1', [makeClip('clip-1', 0, 96000)]);
      const engine = {
        getState: vi.fn().mockReturnValue({ tracks: [track] }),
        splitClip: vi.fn(),
      };
      const host = createMockHost({ engine, selectedTrackId: null, currentTime: 1.0 });
      expect(splitAtPlayhead(host)).toBe(false);
    });

    it('returns false when no track matches selectedTrackId', () => {
      const engine = {
        getState: vi.fn().mockReturnValue({
          tracks: [makeTrack('track-1', [makeClip('clip-1', 0, 96000)])],
        }),
        splitClip: vi.fn(),
      };
      const host = createMockHost({ engine, selectedTrackId: 'track-999', currentTime: 1.0 });
      expect(splitAtPlayhead(host)).toBe(false);
    });

    it('returns false when playhead is not within any clip', () => {
      // Clip spans samples 0..47999 (1 second at 48000Hz)
      // currentTime = 100.0s → way past the clip
      const clip = makeClip('clip-1', 0, 48000);
      const track = makeTrack('track-1', [clip]);

      const engine = {
        getState: vi.fn().mockReturnValue({
          tracks: [track],
        }),
        splitClip: vi.fn(),
      };
      const host = createMockHost({
        engine,
        currentTime: 100.0,
      });

      expect(splitAtPlayhead(host)).toBe(false);
    });

    it('returns false when playhead is exactly at clip start (not strictly inside)', () => {
      // the clip starts at 1 s; the playhead must be after its start
      const clip = makeClip('clip-1', 48000, 48000);
      const track = makeTrack('track-1', [clip]);

      const engine = {
        getState: vi.fn().mockReturnValue({
          tracks: [track],
        }),
        splitClip: vi.fn(),
      };
      const host = createMockHost({
        engine,
        // currentTime = 1.0s → the playhead = clip.startSample (not > startSample)
        currentTime: 1.0,
      });

      expect(splitAtPlayhead(host)).toBe(false);
    });

    it('returns false when playhead is exactly at clip end (not strictly inside)', () => {
      // the clip ends at 1 s
      // the playhead must be before its end
      const clip = makeClip('clip-1', 0, 48000);
      const track = makeTrack('track-1', [clip]);

      const engine = {
        getState: vi.fn().mockReturnValue({
          tracks: [track],
        }),
        splitClip: vi.fn(),
      };
      const host = createMockHost({
        engine,
        // currentTime = 1.0s → the playhead = end boundary (not < end)
        currentTime: 1.0,
      });

      expect(splitAtPlayhead(host)).toBe(false);
    });
  });

  describe('successful split', () => {
    it('returns true and dispatches daw-clip-split when split succeeds', () => {
      const originalClipId = 'clip-original';
      // The left half keeps the original's id (#848); the right half is new.
      const leftClipId = originalClipId;
      const rightClipId = 'clip-right';

      // clip spans 0..96000 (2 seconds); playhead at 1.0s → the playhead at 1 s
      const originalClip = makeClip(originalClipId, 0, 96000);
      const trackBefore = makeTrack('track-1', [originalClip]);

      // After split: the left half under the original id, one new clip
      const leftClip = makeClip(leftClipId, 0, 48000);
      const rightClip = makeClip(rightClipId, 48000, 48000);
      const trackAfter = makeTrack('track-1', [leftClip, rightClip]);

      const engine = {
        getState: vi
          .fn()
          .mockReturnValueOnce({ tracks: [trackBefore] }) // canSplitAtTime
          .mockReturnValueOnce({ tracks: [trackBefore] }) // performSplit before
          .mockReturnValueOnce({ tracks: [trackAfter] }),
        splitClip: vi.fn(),
      };
      const host = createMockHost({
        engine,
        currentTime: 1.0,
      });

      const result = splitAtPlayhead(host);

      expect(result).toBe(true);
      expect(engine.splitClip).toHaveBeenCalledWith('track-1', originalClipId, 1);

      expect(host.events).toHaveLength(1);
      const event = host.events[0];
      expect(event.type).toBe('daw-clip-split');
      expect(event.bubbles).toBe(true);
      expect(event.composed).toBe(true);
      expect(event.detail).toEqual({
        trackId: 'track-1',
        originalClipId,
        leftClipId,
        rightClipId,
      });
    });

    it('the left half is the clip that kept the original id, wherever it sits in the array (#848)', () => {
      const originalClipId = 'clip-original';

      // Intentionally return the right clip first in the array
      const rightClip = makeClip('clip-right', 48000, 48000);
      const leftClip = makeClip(originalClipId, 0, 48000);

      const originalClip = makeClip(originalClipId, 0, 96000);
      const trackBefore = makeTrack('track-1', [originalClip]);
      const trackAfter = makeTrack('track-1', [rightClip, leftClip]); // right before left in array

      const engine = {
        getState: vi
          .fn()
          .mockReturnValueOnce({ tracks: [trackBefore] }) // canSplitAtTime
          .mockReturnValueOnce({ tracks: [trackBefore] }) // performSplit before
          .mockReturnValueOnce({ tracks: [trackAfter] }),
        splitClip: vi.fn(),
      };
      const host = createMockHost({
        engine,
        currentTime: 1.0,
      });

      splitAtPlayhead(host);

      const event = host.events[0];
      expect(event.detail.leftClipId).toBe(originalClipId);
      expect(event.detail.rightClipId).toBe('clip-right');
    });

    it('calls engine.splitClip with the playhead in seconds, whatever the rate', () => {
      const clip = makeClip('clip-1', 0, 192000); // 4 seconds
      const track = makeTrack('track-1', [clip]);

      const leftClip = makeClip('clip-1', 0, 96000);
      const rightClip = makeClip('clip-right', 96000, 96000);
      const trackAfter = makeTrack('track-1', [leftClip, rightClip]);

      const engine = {
        getState: vi
          .fn()
          .mockReturnValueOnce({ tracks: [track] }) // canSplitAtTime
          .mockReturnValueOnce({ tracks: [track] }) // performSplit before
          .mockReturnValueOnce({ tracks: [trackAfter] }),
        splitClip: vi.fn(),
      };
      const host = createMockHost({
        engine,
        currentTime: 2.0,
      });

      splitAtPlayhead(host);

      expect(engine.splitClip).toHaveBeenCalledWith('track-1', 'clip-1', 2);
    });

    it('daw-clip-split event has bubbles=true and composed=true', () => {
      const clip = makeClip('clip-1', 0, 96000);
      const track = makeTrack('track-1', [clip]);

      const leftClip = makeClip('clip-1', 0, 24000);
      const rightClip = makeClip('clip-right', 24000, 72000);
      const trackAfter = makeTrack('track-1', [leftClip, rightClip]);

      const engine = {
        getState: vi
          .fn()
          .mockReturnValueOnce({ tracks: [track] }) // canSplitAtTime
          .mockReturnValueOnce({ tracks: [track] }) // performSplit before
          .mockReturnValueOnce({ tracks: [trackAfter] }),
        splitClip: vi.fn(),
      };
      const host = createMockHost({
        engine,
        currentTime: 0.5,
      });

      splitAtPlayhead(host);

      const splitEvent = host.events[0] as CustomEvent;
      expect(splitEvent.bubbles).toBe(true);
      expect(splitEvent.composed).toBe(true);
    });
  });

  describe('engine no-op (state unchanged)', () => {
    it('returns false when splitClip no-ops (clip IDs unchanged)', () => {
      const clip = makeClip('clip-1', 0, 96000);
      const track = makeTrack('track-1', [clip]);

      // Same state before and after — engine no-oped
      const stateSnapshot = { tracks: [track] };

      const engine = {
        getState: vi
          .fn()
          .mockReturnValueOnce(stateSnapshot) // canSplitAtTime
          .mockReturnValueOnce(stateSnapshot) // performSplit before
          .mockReturnValueOnce(stateSnapshot), // after (unchanged = no-op)
        splitClip: vi.fn(),
      };
      const host = createMockHost({
        engine,
        currentTime: 1.0,
      });

      const result = splitAtPlayhead(host);

      expect(result).toBe(false);
      expect(host.events).toHaveLength(0);
    });
  });

  describe('adapter error after split (#1227)', () => {
    it('returns true and dispatches daw-error + daw-clip-split when splitClip throws after splitting', () => {
      const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
      const clip = makeClip('clip-1', 0, 96000);
      const track = makeTrack('track-1', [clip]);
      const leftClip = makeClip('clip-1', 0, 48000);
      const rightClip = makeClip('clip-right', 48000, 48000);
      const trackAfter = makeTrack('track-1', [leftClip, rightClip]);
      const adapterError = new Error('adapter down');

      const engine = {
        getState: vi
          .fn()
          .mockReturnValueOnce({ tracks: [track] }) // canSplitAtTime
          .mockReturnValueOnce({ tracks: [track] }) // performSplit before
          .mockReturnValueOnce({ tracks: [trackAfter] }), // after (split succeeded)
        splitClip: vi.fn(() => {
          throw adapterError;
        }),
      };
      const host = createMockHost({
        engine,
        currentTime: 1.0,
      });

      const result = splitAtPlayhead(host);

      expect(result).toBe(true);
      expect(consoleError).toHaveBeenCalled();
      expect(host.events).toHaveLength(2);

      const errorEvent = host.events[0] as CustomEvent;
      expect(errorEvent.type).toBe('daw-error');
      expect(errorEvent.bubbles).toBe(true);
      expect(errorEvent.composed).toBe(true);
      expect(errorEvent.detail).toEqual({ operation: 'adapter', error: adapterError });

      const splitEvent = host.events[1] as CustomEvent;
      expect(splitEvent.type).toBe('daw-clip-split');
      expect(splitEvent.detail).toEqual({
        trackId: 'track-1',
        originalClipId: 'clip-1',
        leftClipId: 'clip-1',
        rightClipId: 'clip-right',
      });
    });

    it('delegates adapter error to host.reportAdapterError when provided', () => {
      const clip = makeClip('clip-1', 0, 96000);
      const track = makeTrack('track-1', [clip]);
      const leftClip = makeClip('clip-1', 0, 48000);
      const rightClip = makeClip('clip-right', 48000, 48000);
      const trackAfter = makeTrack('track-1', [leftClip, rightClip]);
      const adapterError = new Error('adapter down');
      const reportAdapterError = vi.fn();

      const engine = {
        getState: vi
          .fn()
          .mockReturnValueOnce({ tracks: [track] })
          .mockReturnValueOnce({ tracks: [track] })
          .mockReturnValueOnce({ tracks: [trackAfter] }),
        splitClip: vi.fn(() => {
          throw adapterError;
        }),
      };
      const host = createMockHost({
        engine,
        currentTime: 1.0,
        reportAdapterError,
      });

      const result = splitAtPlayhead(host);

      expect(result).toBe(true);
      expect(reportAdapterError).toHaveBeenCalledWith(adapterError);
      expect(host.events.map((e) => e.type)).toEqual(['daw-clip-split']);
    });

    it('returns false with no events when splitClip throws without changing the track', () => {
      const consoleWarn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const clip = makeClip('clip-1', 0, 96000);
      const track = makeTrack('track-1', [clip]);
      const stateSnapshot = { tracks: [track] };

      const engine = {
        getState: vi
          .fn()
          .mockReturnValueOnce(stateSnapshot)
          .mockReturnValueOnce(stateSnapshot)
          .mockReturnValueOnce(stateSnapshot),
        splitClip: vi.fn(() => {
          throw new Error('refused');
        }),
      };
      const host = createMockHost({
        engine,
        currentTime: 1.0,
      });

      const result = splitAtPlayhead(host);

      expect(result).toBe(false);
      expect(consoleWarn).toHaveBeenCalled();
      expect(host.events).toHaveLength(0);
    });
  });
});

// ---------------------------------------------------------------------------
// splitAtPlayhead — stop/resume during playback
// ---------------------------------------------------------------------------

describe('splitAtPlayhead', () => {
  function createPlaybackHost(overrides: Partial<SplitHost> = {}): SplitHost & { events: Event[] } {
    const events: Event[] = [];
    return {
      selectedTrackId: 'track-1',
      currentTime: 0.5,
      isPlaying: false,
      engine: null,
      stop: vi.fn(),
      play: vi.fn(),
      dispatchEvent: vi.fn((event: Event) => {
        events.push(event);
        return true;
      }),
      events,
      ...overrides,
    };
  }

  it('stops playback before split and resumes after success', () => {
    const clip = makeClip('clip-1', 0, 96000);
    const track = makeTrack('track-1', [clip]);

    const leftClip = makeClip('clip-1', 0, 24000);
    const rightClip = makeClip('clip-right', 24000, 72000);
    const trackAfter = makeTrack('track-1', [leftClip, rightClip]);

    const stateBefore = { tracks: [track] };
    const engine = {
      getState: vi
        .fn()
        .mockReturnValueOnce(stateBefore) // canSplitAtTime check
        .mockReturnValueOnce(stateBefore) // performSplit before
        .mockReturnValueOnce({ tracks: [trackAfter] }), // after
      splitClip: vi.fn(),
    };

    const host = createPlaybackHost({
      engine,
      currentTime: 0.5,
      isPlaying: true,
    });

    const result = splitAtPlayhead(host);

    expect(result).toBe(true);
    expect(host.stop).toHaveBeenCalledTimes(1);
    expect(host.play).toHaveBeenCalledWith(0.5);
  });

  it('does not stop or resume when not playing', () => {
    const clip = makeClip('clip-1', 0, 96000);
    const track = makeTrack('track-1', [clip]);

    const leftClip = makeClip('clip-1', 0, 24000);
    const rightClip = makeClip('clip-right', 24000, 72000);
    const trackAfter = makeTrack('track-1', [leftClip, rightClip]);

    const stateBefore = { tracks: [track] };
    const engine = {
      getState: vi
        .fn()
        .mockReturnValueOnce(stateBefore) // canSplitAtTime
        .mockReturnValueOnce(stateBefore) // performSplit before
        .mockReturnValueOnce({ tracks: [trackAfter] }), // after
      splitClip: vi.fn(),
    };

    const host = createPlaybackHost({
      engine,
      currentTime: 0.5,
      isPlaying: false,
    });

    const result = splitAtPlayhead(host);

    expect(result).toBe(true);
    expect(host.stop).not.toHaveBeenCalled();
    expect(host.play).not.toHaveBeenCalled();
  });

  it('does not stop or resume when split would be a no-op (no engine)', () => {
    const host = createPlaybackHost({
      engine: null,
      isPlaying: true,
    });

    const result = splitAtPlayhead(host);

    expect(result).toBe(false);
    expect(host.stop).not.toHaveBeenCalled();
    expect(host.play).not.toHaveBeenCalled();
  });

  it('does not stop or resume when no track is selected', () => {
    const engine = {
      getState: vi.fn().mockReturnValue({
        tracks: [makeTrack('track-1', [makeClip('clip-1', 0, 96000)])],
      }),
      splitClip: vi.fn(),
    };
    const host = createPlaybackHost({
      selectedTrackId: null,
      engine,
      isPlaying: true,
      currentTime: 1.0,
    });

    const result = splitAtPlayhead(host);

    expect(result).toBe(false);
    expect(host.stop).not.toHaveBeenCalled();
    expect(host.play).not.toHaveBeenCalled();
  });

  it('does not stop or resume when playhead is not over a clip', () => {
    const clip = makeClip('clip-1', 0, 48000);
    const track = makeTrack('track-1', [clip]);
    const engine = {
      getState: vi.fn().mockReturnValue({ tracks: [track] }),
      splitClip: vi.fn(),
    };
    const host = createPlaybackHost({
      engine,
      isPlaying: true,
      currentTime: 100.0, // way past the clip
    });

    const result = splitAtPlayhead(host);

    expect(result).toBe(false);
    expect(host.stop).not.toHaveBeenCalled();
    expect(host.play).not.toHaveBeenCalled();
  });

  it('resumes playback even when split fails (engine no-op)', () => {
    const clip = makeClip('clip-1', 0, 96000);
    const track = makeTrack('track-1', [clip]);

    // canSplitAtTime passes, but engine no-ops (state unchanged after splitClip)
    const state = { tracks: [track] };
    const engine = {
      getState: vi
        .fn()
        .mockReturnValueOnce(state) // canSplitAtTime
        .mockReturnValueOnce(state) // performSplit before
        .mockReturnValueOnce(state), // after — unchanged, no-op
      splitClip: vi.fn(),
    };

    const host = createPlaybackHost({
      engine,
      currentTime: 0.5,
      isPlaying: true,
    });

    const result = splitAtPlayhead(host);

    expect(result).toBe(false);
    expect(host.stop).toHaveBeenCalledTimes(1);
    // Must resume even though split was a no-op
    expect(host.play).toHaveBeenCalledWith(0.5);
  });
});
