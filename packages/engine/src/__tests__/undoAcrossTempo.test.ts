// A tempo change is no undo step: the states an undo, a redo or an abort goes
// back to are at the tempo there is, each clip on its beat.
import { describe, expect, it, vi } from 'vitest';
import { createArrangement, type Arrangement } from '../arrangement';
import { EditorEngine } from '../EditorEngine';
import { fakeTake } from './helpers/fakeTake';
import type { PlayoutAdapter } from '../types';

const audioBuffer = {
  duration: 9,
  sampleRate: 48000,
  length: 432000,
  numberOfChannels: 1,
} as unknown as AudioBuffer;
const clip = (id: string, start: number) => ({
  id,
  audioBuffer,
  start,
  duration: 1,
  offset: 0,
  sourceDuration: 9,
  gain: 1,
});
const track = (id: string, ...clips: ReturnType<typeof clip>[]) => ({
  id,
  kind: 'audio' as const,
  name: id,
  muted: false,
  soloed: false,
  volume: 1,
  pan: 0,
  clips,
});

/** Track `t` with clip `c` at 4 s, and `u` with `d` at 2 s, at 120 bpm. */
function setUp(adapter?: PlayoutAdapter) {
  const arrangement = createArrangement();
  arrangement.setTracks([track('t', clip('c', 4)), track('u', clip('d', 2))]);
  const engine = new EditorEngine({ arrangement, adapter });
  return { arrangement, engine };
}

const starts = (arrangement: Arrangement) =>
  arrangement.getTracks().flatMap((t) => t.clips.map((c) => c.start as number));
const at = (bpm: number, ...seconds: number[]) =>
  seconds.map((s) => expect.closeTo((s * 120) / bpm, 8));

describe('an edit, a tempo change, and back', () => {
  it('undo and redo: each clip is on its beat, in one statechange', () => {
    const { arrangement, engine } = setUp();
    engine.moveClip('c', 2);
    engine.setTempo(140);
    const heard = vi.fn();
    engine.on('statechange', heard);
    engine.undo();
    expect(starts(arrangement)).toEqual(at(140, 4, 2));
    expect(heard).toHaveBeenCalledTimes(1);
    engine.setTempo(70);
    engine.redo();
    expect(starts(arrangement)).toEqual(at(70, 6, 2));
    engine.setTempo(120);
    engine.undo();
    expect(starts(arrangement)).toEqual(at(120, 4, 2));
  });

  it('an abort, with the tempo set during the transaction', () => {
    const { arrangement, engine } = setUp();
    engine.beginTransaction();
    engine.moveClip('c', 2);
    engine.setTempo(140);
    engine.abortTransaction();
    expect(starts(arrangement)).toEqual(at(140, 4, 2));
  });

  it('an undo of the mix moves no clip and leaves the tracks as they are', () => {
    const { arrangement, engine } = setUp();
    engine.setTrackVolume('t', 0.5);
    engine.setTempo(140);
    const tracks = arrangement.getTracks();
    engine.undo();
    expect(arrangement.getMixer().get('t')!.volume).toBe(1);
    expect(arrangement.getTracks()).toBe(tracks);
  });

  it('a gesture that is under way when the tempo changes', () => {
    const { arrangement, engine } = setUp();
    engine.moveClip('c', 2);
    engine.undo();
    arrangement.setTrackVolume('t', 0.5, { gesture: 'drag' });
    engine.setTempo(140);
    arrangement.setTrackVolume('t', 1, { gesture: 'drag' });
    engine.redo();
    expect(starts(arrangement)).toEqual(at(140, 6, 2));
  });

  it('a track the edit did not touch stays the same object', () => {
    const { arrangement, engine } = setUp();
    engine.moveClip('c', 2);
    engine.setTempo(140);
    const untouched = arrangement.getTracks()[1];
    engine.undo();
    expect(arrangement.getTracks()[1]).toBe(untouched);
  });

  it('states that differ in the mix only go on sharing their tracks', () => {
    const { arrangement, engine } = setUp();
    engine.moveClip('c', 2);
    engine.setTrackVolume('t', 0.5);
    engine.setTempo(140);
    engine.undo();
    engine.undo();
    const kinds: string[] = [];
    arrangement.subscribe((change) => kinds.push(change!.type));
    engine.redo();
    engine.redo();
    expect(kinds).toEqual(['restore', 'restoreMix']);
  });

  it('a tempo at a tick moves the clips after it only', () => {
    let later = 120;
    const adapter = {
      audioContext: { sampleRate: 48000, currentTime: 0 },
      ppqn: 960,
      setTracks: () => undefined,
      setMasterVolume: () => undefined,
      setTrackVolume: () => undefined,
      setTrackMute: () => undefined,
      setTrackSolo: () => undefined,
      setTrackPan: () => undefined,
      getCurrentTime: () => 0,
      isPlaying: () => false,
      dispose: () => undefined,
      setTempo: (bpm: number) => {
        later = bpm;
      },
      secondsToTicks: (s: number) => Math.round(s <= 3 ? s * 1920 : 5760 + (s - 3) * later * 16),
      ticksToSeconds: (t: number) =>
        Math.min(t, 5760) / 1920 + Math.max(0, t - 5760) / (later * 16),
    } as unknown as PlayoutAdapter;
    const { arrangement, engine } = setUp(adapter);
    engine.moveClip('c', 2);
    engine.setTempo(60, 5760);
    engine.undo();
    // 4 s is one second past the tempo at 3 s, which takes two now.
    expect(starts(arrangement)).toEqual([expect.closeTo(5, 8), 2]);
  });

  it('with no engine, and after a new one', () => {
    const { arrangement, engine } = setUp();
    engine.moveClip('c', 2);
    engine.setTempo(140);
    engine.dispose();
    arrangement.undo();
    expect(starts(arrangement)).toEqual(at(140, 4, 2));
    const next = new EditorEngine({ arrangement });
    next.redo();
    expect(starts(arrangement)).toEqual(at(140, 6, 2));
  });

  it('a clip placed with no engine keeps its place, and has its beat from the next one on', () => {
    const { arrangement, engine } = setUp();
    engine.setTempo(140);
    engine.dispose();
    arrangement.moveClip('c', 1);
    const placed = starts(arrangement);
    arrangement.undo();
    arrangement.redo();
    expect(starts(arrangement)).toEqual(placed);
    const next = new EditorEngine({ arrangement });
    next.undo();
    next.setTempo(70);
    next.redo();
    expect(starts(arrangement)).toEqual(placed.map((s) => expect.closeTo(s * 2, 3)));
  });

  it('clips that overlap at the new tempo are there, and apart again at the old one', () => {
    const arrangement = createArrangement();
    arrangement.setTracks([track('t', clip('c', 2), clip('d', 3))]);
    const engine = new EditorEngine({ arrangement });
    engine.moveClip('d', 4);
    engine.setTempo(240);
    engine.undo();
    expect(starts(arrangement)).toEqual(at(240, 2, 3));
    engine.setTempo(120);
    expect(starts(arrangement)).toEqual(at(120, 2, 3));
  });

  it('a clip the tempo would put past the limit of clip times keeps the start it had', () => {
    const arrangement = createArrangement();
    arrangement.setTracks([track('t', clip('c', 3_000_000))]);
    const engine = new EditorEngine({ arrangement });
    engine.moveClip('c', -2_999_000);
    engine.setTempo(60);
    engine.undo();
    expect(starts(arrangement)).toEqual([3_000_000]);
    engine.setTempo(120);
    expect(starts(arrangement)).toEqual([3_000_000]);
  });

  it('the loop stays where the tempo put it, and a take goes on', () => {
    const { arrangement, engine } = setUp();
    engine.setLoopRegion(2, 2.6);
    engine.moveClip('c', 2);
    engine.setTempo(140);
    const { loopStart, loopEnd } = engine.getState();
    const { take } = fakeTake('a');
    arrangement.addTake(take);
    engine.undo();
    expect(engine.getState()).toMatchObject({ loopStart, loopEnd });
    expect(arrangement.takes).toEqual([take]);
  });
});
