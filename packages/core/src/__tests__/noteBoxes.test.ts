// Where the notes of a MIDI clip are drawn, in both editors.
import { describe, expect, it } from 'vitest';
import { placeNotes } from '../noteBoxes';
import type { ClipSegment } from '../clipSegments';
import type { MidiNoteData } from '../types';

const note = (time: number, duration: number): MidiNoteData => ({
  midi: 60,
  name: 'C4',
  time,
  duration,
  velocity: 1,
});
/** A second over 100 pixels, then one over 50. */
const SEGMENTS: readonly ClipSegment[] = [
  { start: 0, end: 1, pixelStart: 0, pixelEnd: 100 },
  { start: 1, end: 2, pixelStart: 100, pixelEnd: 150 },
];
const ONE_ZOOM = { clipOffsetSeconds: 0, pixelsPerSecond: 100 };
const boxes = (
  notes: MidiNoteData[],
  view: Partial<Parameters<typeof placeNotes>[1]>,
  from = 0,
  to = 1000
) =>
  placeNotes(notes, { ...ONE_ZOOM, ...view })(from, to).map(({ x, width }) =>
    [x, width].map((n) => +n.toFixed(6))
  );

describe('placeNotes', () => {
  it('puts a note where it plays in the clip, counted from the first pixel asked for', () => {
    expect(boxes([note(3, 0.5)], {})).toEqual([[300, 50]]);
    expect(boxes([note(3, 0.5)], { clipOffsetSeconds: 1 }, 150)).toEqual([[50, 50]]);
    const [placed] = placeNotes([note(3, 0.5)], ONE_ZOOM)(0, 1000);
    expect(placed.note).toEqual(note(3, 0.5));
  });

  it('puts it where its segments do, as wide as the pixels it lasts', () => {
    const notes = [note(0.5, 0.2), note(0.9, 0.3), note(1.5, 0.2)];
    expect(boxes(notes, { segments: SEGMENTS })).toEqual([
      [50, 20],
      [90, 20],
      [125, 10],
    ]);
  });

  it.each([undefined, [{ start: 0, end: 20, pixelStart: 0, pixelEnd: 2000 }]])(
    'gives a note under 2 pixels wide 2, on each canvas it reaches (segments: %j)',
    (segments) => {
      const notes = [note(9.99, 0.001)];
      expect(boxes(notes, { segments })).toEqual([[999, 2]]);
      expect(boxes(notes, { segments }, 1000, 2000)).toEqual([[-1, 2]]);
      expect(boxes(notes, { segments }, 1001, 2000)).toEqual([]);
      expect(boxes(notes, { segments }, 0, 999)).toEqual([]);
    }
  );

  it.each([undefined, SEGMENTS])(
    'leaves out what ends before the clip (segments: %#)',
    (segments) => {
      expect(
        boxes([note(0, 1), note(1 - 1 / 128, 1 / 128)], { segments, clipOffsetSeconds: 1 })
      ).toEqual([]);
    }
  );

  it('leaves out a note that starts where the segments end, or later', () => {
    expect(boxes([note(2, 1), note(5, 1)], { segments: SEGMENTS })).toEqual([]);
  });

  it('lets a note the clip cuts run on past the edge, at the tempo there', () => {
    const view = { segments: SEGMENTS, clipOffsetSeconds: 1 };
    expect(boxes([note(0.5, 1)], view)).toEqual([[-50, 100]]);
    expect(boxes([note(2.5, 2)], view)).toEqual([[125, 100]]);
    // Under 2 pixels are left inside, of a wider note: nothing to widen.
    expect(boxes([note(0.51, 0.5)], view)).toEqual([[-49, 50]]);
  });

  it('takes that tempo from the nearest segment that has a length', () => {
    const [first, last] = SEGMENTS;
    // Pixels and no length, at both ends: a zoom of its own would be infinite.
    const segments = [
      { start: 0, end: 0, pixelStart: 0, pixelEnd: 1 },
      { ...first, pixelStart: 1, pixelEnd: 101 },
      { ...last, pixelStart: 101, pixelEnd: 151 },
      { start: 2, end: 2, pixelStart: 151, pixelEnd: 152 },
    ];
    const view = { segments, clipOffsetSeconds: 1 };
    expect(boxes([note(0.5, 1)], view)).toEqual([[-50, 101]]);
    expect(boxes([note(2.5, 2)], view)).toEqual([[126, 101]]);
  });

  it('stops at the edges when no segment has a length', () => {
    const none = (pixelEnd: number) => [{ start: 1, end: 1, pixelStart: 0, pixelEnd }];
    expect(boxes([note(0.5, 2)], { segments: none(3) })).toEqual([[0, 3]]);
    expect(boxes([note(0.5, 2)], { segments: none(0) })).toEqual([[0, 2]]);
  });

  it('is the same with one segment as with one zoom', () => {
    const notes = [note(0.5, 1), note(1.3, 0.004), note(2.7, 3)];
    const segments = [{ start: 0, end: 2, pixelStart: 0, pixelEnd: 200 }];
    const view = { clipOffsetSeconds: 1 };
    expect(boxes(notes, { ...view, segments }, 0, 200)).toEqual(boxes(notes, view, 0, 200));
  });

  it('gives none for an empty list of segments', () => {
    expect(boxes([note(0, 1)], { segments: [] })).toEqual([]);
  });
});
