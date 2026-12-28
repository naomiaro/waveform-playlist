/** Where the notes of a MIDI clip are drawn: the one rule of both editors' piano rolls. */

import { clipAndNotesTick } from './midiClipTime';
import type { NotesPlace } from './midiClipTime';
import type { MidiNoteData } from './types';
import type { SnapTempo } from './utils/snap';

/** The least a note is wide, in pixels: a shorter one would be lost. */
const MIN_NOTE_WIDTH = 2;

/** The pixel of the clip, from its left edge, for a beat counted from where its notes begin. */
export type PixelAtBeat = (beat: number) => number;

/**
 * What a view draws evenly: bars (a tick is as wide everywhere, whatever the
 * tempo) or time.
 */
export type NotesAxis = { readonly ticksPerPixel: number } | { readonly pixelsPerSecond: number };

/** How a clip with notes is drawn. */
interface NotesView {
  readonly pixelAtBeat: PixelAtBeat;
  /** In pixels; may be a fraction. */
  readonly clipWidth: number;
}

/** A note, and the pixels it fills of the part of the clip that was asked for. */
interface PlacedNote {
  readonly note: MidiNoteData;
  /** From the first pixel of the part. Below 0 for a note that starts before it. */
  readonly x: number;
  readonly width: number;
}

/**
 * Where the beats of a clip are drawn. On an axis of even bars this is a
 * straight line and reads no tempo; on one of even time it goes through the
 * tempos the clip lies on. It goes on past both ends of the clip. `clipLeft` is
 * the pixel of the timeline the clip's box is drawn from: a whole one, up to a
 * pixel off the clip's start, and a note stays on its own pixel of the timeline
 * whatever clip holds it (the halves of a split).
 */
export function beatPixels(
  clip: NotesPlace,
  axis: NotesAxis,
  tempo: SnapTempo,
  clipLeft: number
): PixelAtBeat {
  const [, notesTick] = clipAndNotesTick(clip, tempo);
  const tickAt = (beat: number) => notesTick + beat * tempo.ppqn;
  if ('ticksPerPixel' in axis) return (beat) => tickAt(beat) / axis.ticksPerPixel - clipLeft;
  return (beat) => tempo.ticksToSeconds(tickAt(beat)) * axis.pixelsPerSecond - clipLeft;
}

/**
 * Places the notes of a clip once, and gives those of any part of it, in pixels of
 * the clip: `placeNotes(notes, view)(from, to)`, for each canvas it is drawn on. A
 * note is at least 2 pixels wide, and is in every part these reach. One the clip
 * cuts runs on past the clip's edge, which the canvas cuts straight; one that ends
 * before the clip, or starts where it ends, is in none.
 */
export function placeNotes(
  notes: readonly MidiNoteData[],
  { pixelAtBeat, clipWidth }: NotesView
): (from: number, to: number) => PlacedNote[] {
  const placed: PlacedNote[] = [];
  for (const note of notes) {
    const x = pixelAtBeat(note.startBeat);
    const end = pixelAtBeat(note.startBeat + note.durationBeats);
    // By its end: 2 pixels of a note that ends just before the clip would reach into it.
    if (end <= 0 || x >= clipWidth) continue;
    placed.push({ note, x, width: Math.max(MIN_NOTE_WIDTH, end - x) });
  }
  return (from, to) =>
    placed
      .filter(({ x, width }) => x + width > from && x < to)
      .map(({ note, x, width }) => ({ note, x: x - from, width }));
}
