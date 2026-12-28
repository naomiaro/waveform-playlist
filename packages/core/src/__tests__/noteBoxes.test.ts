// Where the notes of a MIDI clip are drawn, in both editors.
import { describe, expect, it } from 'vitest';
import { beatPixels, placeNotes, tempoOf } from '../index';
import type { MidiNoteData, NotesAxis } from '../index';

const note = (startBeat: number, durationBeats: number): MidiNoteData => ({
  midi: 60,
  name: 'C4',
  startBeat,
  durationBeats,
  velocity: 1,
});
/** A beat over 100 pixels. */
const VIEW = { pixelAtBeat: (beat: number) => beat * 100, clipWidth: 1000 };
const boxes = (notes: MidiNoteData[], view = VIEW, from = 0, to = 1000) =>
  placeNotes(notes, view)(from, to).map(({ x, width }) => [x, width].map((n) => +n.toFixed(6)));

describe('placeNotes', () => {
  it('puts a note on its beats, counted from the first pixel asked for', () => {
    expect(boxes([note(3, 0.5)])).toEqual([[300, 50]]);
    expect(boxes([note(3, 0.5)], VIEW, 150)).toEqual([[150, 50]]);
    const [placed] = placeNotes([note(3, 0.5)], VIEW)(0, 1000);
    expect(placed.note).toEqual(note(3, 0.5));
  });

  it('gives a note under 2 pixels wide 2, on each canvas it reaches', () => {
    const view = { ...VIEW, clipWidth: 2000 };
    const notes = [note(9.99, 0.001)];
    expect(boxes(notes, view)).toEqual([[999, 2]]);
    expect(boxes(notes, view, 1000, 2000)).toEqual([[-1, 2]]);
    expect(boxes(notes, view, 1001, 2000)).toEqual([]);
    expect(boxes(notes, view, 0, 999)).toEqual([]);
  });

  it('leaves out what ends before the clip or starts where it ends, and lets a cut note run on', () => {
    const view = { pixelAtBeat: (beat: number) => (beat - 1) * 100, clipWidth: 200 };
    expect(boxes([note(0, 1), note(1 - 1 / 128, 1 / 128), note(3, 1), note(5, 1)], view)).toEqual(
      []
    );
    expect(boxes([note(0.5, 1), note(2.5, 2)], view)).toEqual([
      [-50, 100],
      [150, 200],
    ]);
  });
});

describe('beatPixels', () => {
  const tempo = tempoOf({
    tempos: [
      { beat: 0, bpm: 120 },
      { beat: 2, bpm: 60 },
    ],
  });
  const clip = { start: 0.5, startBeat: 1, offset: 0, offsetBeats: 0 };
  /** From where the box of a clip at `place` is drawn: on a whole pixel. */
  const pixels = (axis: NotesAxis, clipLeft: number, place = clip, at = tempo) =>
    [0, 1, 2, 3].map((beat) => beatPixels(place, axis, at, clipLeft)(beat));

  it('is a straight line on an axis of even bars, and converts nothing', () => {
    const noTime = {
      ...tempo,
      beatToSeconds: () => {
        throw new Error('converted');
      },
    };
    const axis = { pixelsPerBeat: 96 };
    expect(pixels(axis, 96, clip, noTime)).toEqual([0, 96, 192, 288]);
    expect(pixels(axis, 96, { ...clip, offsetBeats: 0.5 }, noTime)).toEqual([-48, 48, 144, 240]);
  });

  it('follows the tempos on an axis of even time', () => {
    const axis = { pixelsPerSecond: 100 };
    expect(pixels(axis, 50)).toEqual([0, 50, 150, 250]);
    // The notes begin half a second before the clip, at the first tempo.
    const trimmed = { start: 0, startBeat: 0, offset: 0.5, offsetBeats: 1 };
    expect(pixels(axis, 0, trimmed)).toEqual([-50, 0, 50, 100]);
  });

  it('keeps the notes on their pixels of the timeline when a part of the clip is drawn from another one', () => {
    // The second half of a split 1503/960 of a beat in, whose notes still begin at beat 1.
    const half = {
      start: 1503 / 1920,
      startBeat: 1503 / 960,
      offset: 543 / 1920,
      offsetBeats: 543 / 960,
    };
    const onTimeline = (axis: NotesAxis, left: number, place = clip) =>
      pixels(axis, left, place).map((x) => x + left);
    expect(onTimeline({ pixelsPerBeat: 96 }, 150, half)).toEqual([96, 192, 288, 384]);
    expect(onTimeline({ pixelsPerSecond: 100 }, 78, half)).toEqual([50, 100, 200, 300]);
  });

  it('reads the seconds of a clip that has no beats yet', () => {
    const place = { start: 0.5, offset: 0.25 };
    expect(pixels({ pixelsPerBeat: 96 }, 96, place as typeof clip)).toEqual([-48, 48, 144, 240]);
  });
});
