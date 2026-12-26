/** Where the notes of a MIDI clip are drawn: the one rule of both editors' piano rolls. */

import { segmentPixel } from './clipSegments';
import type { ClipSegment } from './clipSegments';
import type { MidiNoteData } from './types';

/** The least a note is wide, in pixels: a shorter one would be lost. */
const MIN_NOTE_WIDTH = 2;

/** How a clip with notes is drawn. */
interface NotesView {
  /** Where in the notes the clip starts to play. */
  readonly clipOffsetSeconds: number;
  /** The zoom of a clip without `segments`. */
  readonly pixelsPerSecond: number;
  /** In seconds from the clip's start, for a clip whose pixels are of different lengths. */
  readonly segments?: readonly ClipSegment[];
}

/** A note, and the pixels it fills of the part of the clip that was asked for. */
interface PlacedNote {
  readonly note: MidiNoteData;
  /** From the first pixel of the part. Below 0 for a note that starts before it. */
  readonly x: number;
  readonly width: number;
}

/** Pixels per second of a segment that has a length; 0 without one. */
const zoomOf = (segment: ClipSegment | undefined): number =>
  segment ? (segment.pixelEnd - segment.pixelStart) / (segment.end - segment.start) : 0;

/** `segmentPixel`, going on past both ends at the zoom of the nearest segment with a length. */
function pixelPastEnds(segments: readonly ClipSegment[]): (seconds: number) => number {
  const inside = segmentPixel(segments);
  const first = segments[0];
  const last = segments[segments.length - 1];
  const withLength = segments.filter(({ start, end }) => end > start);
  const zoomBefore = zoomOf(withLength[0]);
  const zoomAfter = zoomOf(withLength[withLength.length - 1]);
  return (seconds) => {
    if (seconds < first.start) return first.pixelStart + (seconds - first.start) * zoomBefore;
    if (seconds > last.end) return last.pixelEnd + (seconds - last.end) * zoomAfter;
    return inside(seconds);
  };
}

/**
 * Places the notes of a clip once, and gives those of any part of it, in pixels of
 * the clip: `placeNotes(notes, view)(from, to)`, for each canvas it is drawn on. A
 * note is at least 2 pixels wide, and is in every part these reach. One the clip
 * cuts runs on past the clip's edge, which the canvas cuts straight; one that ends
 * before the clip, or starts where its segments end, is in none.
 */
export function placeNotes(
  notes: readonly MidiNoteData[],
  { clipOffsetSeconds, pixelsPerSecond, segments }: NotesView
): (from: number, to: number) => PlacedNote[] {
  if (segments?.length === 0) return () => [];
  const pixelAt = segments && pixelPastEnds(segments);
  const clipEnd = segments ? segments[segments.length - 1].end : Infinity;
  const placed: PlacedNote[] = [];
  for (const note of notes) {
    const start = note.time - clipOffsetSeconds;
    const end = start + note.duration;
    // By time: 2 pixels of a note that ends just before the clip would reach into it.
    if (end <= 0 || start >= clipEnd) continue;
    const x = pixelAt ? pixelAt(start) : start * pixelsPerSecond;
    const width = pixelAt ? pixelAt(end) - x : note.duration * pixelsPerSecond;
    placed.push({ note, x, width: Math.max(MIN_NOTE_WIDTH, width) });
  }
  return (from, to) =>
    placed
      .filter(({ x, width }) => x + width > from && x < to)
      .map(({ note, x, width }) => ({ note, x: x - from, width }));
}
