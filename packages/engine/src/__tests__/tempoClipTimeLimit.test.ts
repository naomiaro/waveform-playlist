/**
 * A tempo change that would move a clip with a `startTick` to the limit of
 * clip times (2^22 s) or past it is refused before anything changes (#1066),
 * as a move or a trim stops before the limit.
 */
import { describe, it, expect, vi } from 'vitest';
import { CLIP_TIME_LIMIT_SECONDS, createClipFromSeconds } from '@waveform-playlist/core';
import type { AudioClip, ClipTrack } from '@waveform-playlist/core';
import { EditorEngine } from '../EditorEngine';
import type { PlayoutAdapter } from '../types';

const PPQN = 960;
/** The tick that is `seconds` from the start at `bpm`. */
const tickAt = (seconds: number, bpm: number) => (seconds * bpm * PPQN) / 60;

function trackWith(clip: AudioClip): ClipTrack {
  return {
    id: 't',
    kind: 'audio',
    name: 'T',
    clips: [clip],
    muted: false,
    soloed: false,
    volume: 1,
    pan: 0,
  };
}

/** A clip of 10 s whose start, at 120 BPM, is half the limit less 20 s. */
function engineWithFarClip(adapter?: PlayoutAdapter) {
  const start = CLIP_TIME_LIMIT_SECONDS / 2 - 20;
  const clip = {
    ...createClipFromSeconds({ start, duration: 10, sourceDuration: 10 }),
    id: 'far',
    startTick: tickAt(start, 120),
  };
  const engine = new EditorEngine({ bpm: 120, ppqn: PPQN, adapter });
  engine.setTracks([trackWith(clip)]);
  const onState = vi.fn();
  engine.on('statechange', onState);
  const startOf = () => engine.getState().tracks[0].clips[0].start;
  return { engine, onState, startOf, start };
}

describe('setTempo refuses a tempo that moves a clip to the limit (#1066)', () => {
  it('without an adapter: a RangeError naming the clip, and nothing changes', () => {
    const { engine, onState, startOf, start } = engineWithFarClip();
    // At 60 BPM the start doubles (2^22 - 40) and the clip ends 30 s before
    // the limit; at 59 BPM it would start past it.
    expect(() => engine.setTempo(59)).toThrow(RangeError);
    expect(() => engine.setTempo(59)).toThrow(
      /^\[waveform-playlist\] setTempo\(59\): Track "t", clip "far": start must be less than 4194304 seconds/
    );
    expect(engine.getState().bpm).toBe(120);
    expect(startOf()).toBe(start);
    expect(onState).not.toHaveBeenCalled();
  });

  it('a tempo that keeps every clip below the limit is made', () => {
    const { engine, startOf, start } = engineWithFarClip();
    engine.setTempo(60);
    expect(engine.getState().bpm).toBe(60);
    expect(startOf()).toBe(start * 2);
  });

  it('the adapter is not told of a refused tempo, and its preview is what is checked', () => {
    const adapter = mockAdapter();
    const { engine } = engineWithFarClip(adapter);
    expect(() => engine.setTempo(59)).toThrow(RangeError);
    expect(adapter.previewTempo).toHaveBeenCalledWith(59);
    expect(adapter.setTempo).not.toHaveBeenCalled();
  });

  it('a tempo that keeps the start below the limit and moves the end past it is refused', () => {
    // Starts 3 s before half the limit and lasts 10 s: at 60 BPM it would
    // start 6 s before the limit and end 14 s past it.
    const start = CLIP_TIME_LIMIT_SECONDS / 2 - 3;
    const clip = {
      ...createClipFromSeconds({ start, duration: 10, sourceDuration: 10 }),
      id: 'far',
      startTick: tickAt(start, 120),
    };
    const engine = new EditorEngine({ bpm: 120, ppqn: PPQN });
    engine.setTracks([trackWith(clip)]);
    expect(() => engine.setTempo(60)).toThrow(
      /clip "far": the end \(start \+ duration\) must be less/
    );
    expect(engine.getState().tracks[0].clips[0].start).toBe(start);
  });

  it('without an adapter a tempo at a tick is checked too (the engine has one tempo)', () => {
    const { engine, startOf, start } = engineWithFarClip();
    expect(() => engine.setTempo(59, 0)).toThrow(RangeError);
    expect(engine.getState().bpm).toBe(120);
    expect(startOf()).toBe(start);
  });

  it("with an adapter that has no ticksToSeconds a tempo at a tick is checked (the engine's one tempo)", () => {
    const { ticksToSeconds: _t, secondsToTicks: _s, previewTempo: _p, ...adapter } = mockAdapter();
    const { engine, startOf, start } = engineWithFarClip(adapter);
    adapter.setTempo.mockClear(); // the bpm the engine was given
    expect(() => engine.setTempo(59, 0)).toThrow(RangeError);
    expect(adapter.setTempo).not.toHaveBeenCalled();
    expect(startOf()).toBe(start);
  });

  it('with an adapter that has no preview: one tempo is checked, a tempo at a tick is not', () => {
    const { previewTempo: _none, ...adapter } = mockAdapter();
    const { engine } = engineWithFarClip(adapter);
    expect(() => engine.setTempo(59)).toThrow(RangeError);
    expect(adapter.setTempo).not.toHaveBeenCalled();
    const before = engine.getState().tracks[0].clips[0].start;
    // The documented gap: the adapter's tempo map is unknown to the engine.
    engine.setTempo(59, 0);
    expect(adapter.setTempo).toHaveBeenCalledWith(59, 0);
    // No clip is stored past the limit: it keeps the start it had.
    expect(engine.getState().tracks[0].clips[0].start).toBe(before);
  });

  it('a tempo at a tick is checked with the preview of the adapter', () => {
    const adapter = mockAdapter();
    const { engine } = engineWithFarClip(adapter);
    expect(() => engine.setTempo(59, 0)).toThrow(RangeError);
    expect(adapter.previewTempo).toHaveBeenCalledWith(59, 0);
    expect(adapter.setTempo).not.toHaveBeenCalled();
  });
});

/** An adapter whose tempo is one value for the whole timeline. */
function mockAdapter() {
  let bpm = 120;
  const toSeconds = (tick: number, at: number) => (tick * 60) / (PPQN * at);
  return {
    audioContext: { sampleRate: 48000, state: 'running' } as unknown as AudioContext,
    ppqn: PPQN,
    init: vi.fn().mockResolvedValue(undefined),
    setTracks: vi.fn(),
    play: vi.fn(),
    pause: vi.fn(),
    stop: vi.fn(),
    seek: vi.fn(),
    getCurrentTime: vi.fn().mockReturnValue(0),
    isPlaying: vi.fn().mockReturnValue(false),
    setMasterVolume: vi.fn(),
    setTrackVolume: vi.fn(),
    setTrackMute: vi.fn(),
    setTrackSolo: vi.fn(),
    setTrackPan: vi.fn(),
    setLoop: vi.fn(),
    setTempo: vi.fn((next: number) => {
      bpm = next;
    }),
    ticksToSeconds: vi.fn((tick: number) => toSeconds(tick, bpm)),
    secondsToTicks: vi.fn((seconds: number) => Math.round((seconds * PPQN * bpm) / 60)),
    previewTempo: vi.fn((next: number) => (tick: number) => toSeconds(tick, next)),
    dispose: vi.fn(),
  } satisfies PlayoutAdapter;
}
