/** Where the notes of a MIDI clip are drawn: the one rule of both editors' piano rolls. */

import { clipAndNotesBeat } from './midiClipTime';
import type { NotesPlace } from './midiClipTime';
import type { MidiNoteData } from './types';
import type { SongTempo } from './tempoMap';
import type { TimelineAxis } from './timelineAxis';

/** The least a note is wide, in pixels: a shorter one would be lost. */
const MIN_NOTE_WIDTH = 2;

/** The pixel of the clip, from its left edge, for a beat counted from where its notes begin. */
export type PixelAtBeat = (beat: number) => number;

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
 * Where the beats of a clip are drawn on a timeline (`axis`, a `TimelineAxis`). It goes
 * on past both ends of the clip. `clipLeft` is the pixel of the timeline the clip's box
 * is drawn from: a whole one, up to a pixel off the clip's start, and a note stays on
 * its own pixel of the timeline whatever clip holds it (the halves of a split).
 */
export function beatPixels(
  clip: NotesPlace,
  axis: Pick<TimelineAxis, 'pixelAtBeat'>,
  tempo: SongTempo,
  clipLeft: number
): PixelAtBeat {
  const [, notesBeat] = clipAndNotesBeat(clip, tempo);
  return (beat) => axis.pixelAtBeat(notesBeat + beat) - clipLeft;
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
