/**
 * A tempo change that would move a clip with a `startTick` to the limit of
 * clip times (2^22 s) or past it is refused before anything changes (#1066),
 * as a move or a trim stops before the limit.
 */
import { describe, it, expect, vi } from 'vitest';
import { CLIP_TIME_LIMIT_SECONDS, createClipFromSeconds } from '@waveform-playlist/core';
import type { AudioClip, ClipTrack } from '@waveform-playlist/core';
import { TicksEngine as EditorEngine } from './helpers/ticksEngine';
import type { PlayoutAdapter } from '../types';
import { mapAdapter } from './helpers/mapAdapter';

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

  it('the adapter is not told of a refused tempo', () => {
    const adapter = mapAdapter();
    const { engine } = engineWithFarClip(adapter);
    adapter.log.length = 0;
    expect(() => engine.setTempo(59)).toThrow(RangeError);
    expect(adapter.log).toEqual([]);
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

  it('without an adapter a tempo at a tick is checked too', () => {
    const { engine, startOf, start } = engineWithFarClip();
    expect(() => engine.setTempo(59, 0)).toThrow(RangeError);
    expect(engine.getState().bpm).toBe(120);
    expect(startOf()).toBe(start);
  });

  it('a tempo at a tick is checked too, and the adapter is not told of it', () => {
    const adapter = mapAdapter();
    const { engine, startOf, start } = engineWithFarClip(adapter);
    adapter.log.length = 0;
    // Six beats at 120, and what comes after at 1 bpm.
    expect(() => engine.setTempo(1, 5760)).toThrow(RangeError);
    expect(adapter.log).toEqual([]);
    expect(startOf()).toBe(start);
    expect(engine.getState().bpm).toBe(120);
  });
});
