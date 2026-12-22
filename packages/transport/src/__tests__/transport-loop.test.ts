import { describe, it, expect, vi } from 'vitest';
import type { ClipTrack, AudioClip } from '@waveform-playlist/core';
import { Transport } from '../transport';
import type { Tick, Sample } from '../types';

function createMockAudioContext(currentTime = 0) {
  return {
    sampleRate: 48000,
    currentTime,
    state: 'running',
    createGain: vi.fn(() => ({
      gain: {
        value: 1,
        setValueAtTime: vi.fn(),
        linearRampToValueAtTime: vi.fn(),
        exponentialRampToValueAtTime: vi.fn(),
        setValueCurveAtTime: vi.fn(),
        cancelScheduledValues: vi.fn(),
      },
      connect: vi.fn(),
      disconnect: vi.fn(),
    })),
    createChannelSplitter: vi.fn(() => ({ connect: vi.fn(), disconnect: vi.fn() })),
    createChannelMerger: vi.fn(() => ({ connect: vi.fn(), disconnect: vi.fn() })),
    createBuffer: vi.fn(() => ({
      duration: 0.05,
      length: 2400,
      sampleRate: 48000,
      numberOfChannels: 1,
      getChannelData: vi.fn(() => new Float32Array(2400)),
    })),
    createBufferSource: vi.fn(() => ({
      buffer: null,
      connect: vi.fn(),
      disconnect: vi.fn(),
      start: vi.fn(),
      stop: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
    destination: { connect: vi.fn() },
  } as unknown as AudioContext;
}

function makeClip(start: number, duration: number): AudioClip {
  return {
    id: `clip-${start}`,
    start,
    duration,
    offset: 0,
    sourceDuration: duration,
    gain: 1,
    audioBuffer: {
      duration,
      length: Math.round(duration * 48000),
      sampleRate: 48000,
      numberOfChannels: 1,
      getChannelData: vi.fn(),
      copyFromChannel: vi.fn(),
      copyToChannel: vi.fn(),
    } as unknown as AudioBuffer,
  };
}

function makeTrack(clips: AudioClip[]): ClipTrack {
  return {
    id: 'track-1',
    kind: 'audio',
    name: 'Track 1',
    clips,
    muted: false,
    soloed: false,
    volume: 1,
    pan: 0,
  };
}

describe('Transport loop APIs', () => {
  it('setLoop accepts ticks as primary API', () => {
    const ctx = createMockAudioContext();
    const transport = new Transport(ctx);
    expect(() => transport.setLoop(true, 0 as Tick, 3840 as Tick)).not.toThrow();
  });

  it('setLoopSeconds converts seconds to ticks', () => {
    const ctx = createMockAudioContext();
    const transport = new Transport(ctx);
    expect(() => transport.setLoopSeconds(true, 0, 2)).not.toThrow();
  });

  it('setLoopSamples converts samples to ticks', () => {
    const ctx = createMockAudioContext();
    const transport = new Transport(ctx);
    expect(() => transport.setLoopSamples(true, 0 as Sample, 96000 as Sample)).not.toThrow();
  });

  it('loop wrap lets ending-pass clip finish and schedules next pass at boundary', () => {
    const ctx = createMockAudioContext(0);
    const transport = new Transport(ctx, { schedulerLookahead: 0.2, tempo: 120 });
    transport.setTracks([makeTrack([makeClip(0, 5)])]);
    transport.setLoopSeconds(true, 2, 3);
    transport.play(1.5);
    const sources = (ctx.createBufferSource as ReturnType<typeof vi.fn>).mock.results;
    expect(sources).toHaveLength(1);
    const pass1 = sources[0].value;
    expect(pass1.start).toHaveBeenCalledWith(0, 1.5, 1.5);

    // Advance into the lookahead window before loopEnd (2.85s -> target 3.05s > 3.0s).
    (ctx as { currentTime: number }).currentTime = 1.35;
    (transport as unknown as { _tick: () => void })._tick();

    expect(pass1.stop).not.toHaveBeenCalled();
    expect(sources).toHaveLength(2);
    const pass2 = sources[1].value;
    const [when, offset, duration] = pass2.start.mock.calls[0];
    // Boundary at timeline 3.0s is audioTime 1.5s (play started at 1.5s when currentTime was 0).
    expect(when).toBeCloseTo(1.5, 3);
    expect(offset).toBeCloseTo(2.0, 6);
    expect(duration).toBeCloseTo(1.0, 6);
    transport.dispose();
  });

  it('loop wrap schedules a clip starting at loopStart and metronome downbeat at the boundary', () => {
    const ctx = createMockAudioContext(0);
    const transport = new Transport(ctx, { schedulerLookahead: 0.2, tempo: 120 });
    transport.setTracks([makeTrack([makeClip(2, 5)])]);
    transport.setLoopSeconds(true, 2, 3);
    transport.setMetronomeEnabled(true);
    transport.play(2.0);
    (transport as unknown as { _tick: () => void })._tick(); // schedules pass-1 clip and downbeat

    const sources = (ctx.createBufferSource as ReturnType<typeof vi.fn>).mock.results;
    const pass1Clip = sources[0].value;
    expect(pass1Clip.start).toHaveBeenCalledWith(0, 0, 1);

    // Advance to 2.85s (target 3.05s wraps past 3.0s into [2.0s, 2.05s)).
    const beforeWrapCount = sources.length;
    (ctx as { currentTime: number }).currentTime = 0.85;
    (transport as unknown as { _tick: () => void })._tick();

    expect(pass1Clip.stop).not.toHaveBeenCalled();
    // 2.5s metronome beat (scheduled in [2.2s, 3.0s) before wrap) + next-pass clip + downbeat.
    expect(sources.length).toBe(beforeWrapCount + 3);
    const beatBeforeWrap = sources[beforeWrapCount].value;
    expect(beatBeforeWrap.start.mock.calls[0][0]).toBeCloseTo(0.5, 3);
    expect(beatBeforeWrap.stop).not.toHaveBeenCalled();
    for (let i = beforeWrapCount + 1; i < sources.length; i++) {
      expect(sources[i].value.start.mock.calls[0][0]).toBeCloseTo(1.0, 3);
    }
    transport.dispose();
  });
});
