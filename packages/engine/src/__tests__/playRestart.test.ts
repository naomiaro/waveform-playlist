// A play() while the engine plays starts the new play at its own position.
// The native transport refuses play() while it plays, so the engine stops the
// adapter first; that stop is part of the restart: no 'stop' event.
import { describe, it, expect, vi } from 'vitest';
import { EditorEngine } from '../EditorEngine';
import type { PlayoutAdapter } from '../types';

const mockAudioContext = { sampleRate: 48000, state: 'running' } as unknown as AudioContext;

/** An adapter that, like the native transport, ignores play() while it plays. */
function transportLikeAdapter() {
  let playing = false;
  let position = 0;
  let ended: (() => void) | null = null;
  const calls: string[] = [];
  const adapter: PlayoutAdapter = {
    audioContext: mockAudioContext,
    ppqn: 960,
    init: vi.fn().mockResolvedValue(undefined),
    setTracks: vi.fn(),
    play: vi.fn((start: number) => {
      calls.push('play');
      if (playing) return;
      playing = true;
      position = start;
    }),
    pause: vi.fn(() => {
      playing = false;
    }),
    stop: vi.fn(() => {
      calls.push('stop');
      playing = false;
    }),
    seek: vi.fn((time: number) => {
      position = time;
    }),
    getCurrentTime: vi.fn(() => position),
    isPlaying: vi.fn(() => playing),
    setMasterVolume: vi.fn(),
    setTrackVolume: vi.fn(),
    setTrackMute: vi.fn(),
    setTrackSolo: vi.fn(),
    setTrackPan: vi.fn(),
    setLoop: vi.fn(),
    setTempo: vi.fn(),
    ticksToSeconds: vi.fn((tick: number) => (tick * 60) / (960 * 120)),
    secondsToTicks: vi.fn((seconds: number) => Math.round((seconds * 960 * 120) / 60)),
    onPlaybackEnded: vi.fn((callback: (() => void) | null) => {
      ended = callback;
    }),
    dispose: vi.fn(),
  };
  return {
    adapter,
    calls,
    position: () => position,
    playing: () => playing,
    reportEnded: () => ended?.(),
  };
}

describe('EditorEngine: play() while playing restarts', () => {
  it('a second play starts the adapter at the new position', () => {
    const fake = transportLikeAdapter();
    const engine = new EditorEngine({ adapter: fake.adapter, sampleRate: 48000 });
    engine.play(1);
    engine.play(3, 4);
    expect(fake.playing()).toBe(true);
    expect(fake.position()).toBe(3);
    expect(fake.calls).toEqual(['play', 'stop', 'play']);
    expect(engine.getState().isPlaying).toBe(true);
    engine.dispose();
  });

  it('sends no stop event for the restart, and stop() then returns to the new start', () => {
    const fake = transportLikeAdapter();
    const engine = new EditorEngine({ adapter: fake.adapter, sampleRate: 48000 });
    const events: string[] = [];
    engine.on('stop', () => events.push('stop'));
    engine.on('play', () => events.push('play'));
    engine.play(1);
    engine.play(3);
    expect(events).toEqual(['play', 'play']);
    engine.stop();
    expect(engine.getCurrentTime()).toBe(3);
    engine.dispose();
  });

  it('a play from stopped or paused does not stop the adapter first', () => {
    const fake = transportLikeAdapter();
    const engine = new EditorEngine({ adapter: fake.adapter, sampleRate: 48000 });
    engine.play(1);
    engine.pause();
    engine.play();
    engine.stop();
    fake.calls.length = 0;
    engine.play(2);
    expect(fake.calls).toEqual(['play']);
    engine.dispose();
  });

  it('the end of the earlier bounded play does not end the new play', async () => {
    const fake = transportLikeAdapter();
    const engine = new EditorEngine({ adapter: fake.adapter, sampleRate: 48000 });
    const stops: number[] = [];
    engine.on('stop', () => stops.push(1));
    engine.play(1, 2);
    // The adapter reports the end of the first play; the engine handles it in
    // a microtask, and a new play lands before that microtask runs.
    fake.reportEnded();
    engine.play(3, 4);
    await Promise.resolve();
    expect(engine.getState().isPlaying).toBe(true);
    expect(stops).toHaveLength(0);
    // The new play's own end still stops it.
    fake.reportEnded();
    await Promise.resolve();
    expect(engine.getState().isPlaying).toBe(false);
    expect(stops).toHaveLength(1);
    engine.dispose();
  });

  it('a restart the adapter refuses leaves the engine stopped, with a stop event', () => {
    const fake = transportLikeAdapter();
    const engine = new EditorEngine({ adapter: fake.adapter, sampleRate: 48000 });
    const stops: number[] = [];
    engine.on('stop', () => stops.push(1));
    engine.play(1);
    (fake.adapter.play as ReturnType<typeof vi.fn>).mockImplementationOnce(() => {
      throw new Error('refused');
    });
    expect(() => engine.play(3)).toThrow('refused');
    // The first play was stopped by the restart: nothing plays, and the
    // engine says so, as after any stop (the cursor back at its start).
    expect(fake.playing()).toBe(false);
    expect(engine.getState().isPlaying).toBe(false);
    expect(engine.getCurrentTime()).toBe(1);
    expect(stops).toHaveLength(1);
    engine.dispose();
  });
});
