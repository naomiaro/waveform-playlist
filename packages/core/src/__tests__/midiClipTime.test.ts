import { describe, expect, it } from 'vitest';
import { createClipId, midiNotesEndBeat, secondsAtTick, tempoOf, timedNotes } from '../index';
import type { MidiClip, MidiNoteData, MusicalTime, SnapTempo } from '../index';

const PPQN = 960;

const note = (startBeat: number, durationBeats: number): MidiNoteData => ({
  midi: 60,
  name: 'C4',
  startBeat,
  durationBeats,
  velocity: 0.8,
});

const clipOf = (notes: readonly MidiNoteData[], ticks: Partial<MidiClip>): MidiClip => ({
  id: createClipId(),
  start: 0,
  duration: 1,
  offset: 0,
  sourceDuration: 1,
  startTick: 0,
  offsetTicks: 0,
  durationTicks: 3840,
  midiNotes: notes,
  ...ticks,
});

const tempo = (tempos: MusicalTime['tempos']): SnapTempo => tempoOf({ tempos, meters: [] }, PPQN);

/** 120 bpm, then 60 from beat 2. */
const SLOWER = tempo([
  { tick: 0, bpm: 120 },
  { tick: 1920, bpm: 60 },
]);

const startsOf = (clip: MidiClip, at: SnapTempo) => timedNotes(clip, at).map((n) => n.start);

describe('timedNotes', () => {
  it('times each note through the tempos the clip lies on', () => {
    const notes = [note(0, 1), note(2, 0.5), note(3, 0.5), note(1, 2)];
    const timed = timedNotes(clipOf(notes, {}), SLOWER);
    expect(timed.map((n) => n.start)).toEqual([0, 1, 2, 0.5]);
    // Beat 1 to 3: half a second at 120, one second at 60.
    expect(timed[3].duration).toBe(1.5);
    expect(timed.map((n) => n.note)).toEqual(notes);
  });

  it('counts from the start of the clip, also for one that starts later', () => {
    expect(startsOf(clipOf([note(0, 1), note(1, 1)], { startTick: 1920 }), SLOWER)).toEqual([0, 1]);
  });

  it('gives a note before the window a start below 0, not cut', () => {
    const clip = clipOf([note(0, 2)], { startTick: 960, offsetTicks: 960 });
    expect(timedNotes(clip, SLOWER)).toMatchObject([{ start: -0.5, duration: 1 }]);
  });

  it('goes on at the first tempo for notes that begin before the song', () => {
    const clip = clipOf([note(0, 1), note(1, 1)], { offsetTicks: 960 });
    const ramp = tempo([
      { tick: 0, bpm: 120 },
      { tick: 1920, bpm: 60, interpolation: 'linear' },
    ]);
    expect(startsOf(clip, SLOWER)).toEqual([-0.5, 0]);
    expect(startsOf(clip, ramp)).toEqual([-0.5, 0]);
  });

  it('reads the seconds of a clip that has no ticks yet', () => {
    const none = { startTick: undefined, offsetTicks: undefined, durationTicks: undefined };
    const clip = clipOf([note(0, 1), note(1, 1)], { ...none, start: 1, offset: 0.5 });
    expect(startsOf(clip, SLOWER)).toEqual([-0.5, 0]);
    const atZero = clipOf([note(0, 1), note(1, 1)], { ...none, start: 0, offset: 0.5 });
    expect(startsOf(atZero, SLOWER)).toEqual([-0.5, 0]);
  });
});

describe('midiNotesEndBeat', () => {
  it('is the beat the last note ends on, and at least 1', () => {
    expect(midiNotesEndBeat([])).toBe(1);
    expect(midiNotesEndBeat([note(0, 0.25)])).toBe(1);
    expect(midiNotesEndBeat([note(3, 2), note(4, 0.5)])).toBe(5);
  });
});

describe('secondsAtTick', () => {
  it('is a place on the clip-time grid, on both sides of tick 0', () => {
    const odd = tempo([{ tick: 0, bpm: 137 }]);
    for (const tick of [-1001, -1, 0, 1, 1001]) {
      const units = secondsAtTick(odd, tick) * 282_240_000;
      expect(Math.abs(units - Math.round(units))).toBeLessThan(1e-6);
      expect(secondsAtTick(odd, tick)).toBeCloseTo((tick * 60) / (137 * PPQN), 8);
    }
  });
});
