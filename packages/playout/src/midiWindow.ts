import type { TimedNote } from '@waveform-playlist/core';

/**
 * The shortest part of a note that is played, in seconds: well below a sample.
 * A note on a beat such as 1/3 can reach a rounding error past the edge of its
 * clip, and would be struck there.
 */
const SHORTEST_SECONDS = 1e-6;

/**
 * The part of a MIDI note that sounds inside its clip (#838).
 *
 * A MIDI clip is a window on its note list, as an audio clip is a window on
 * its buffer. A split gives both halves the whole list, each with its own
 * window, so every reader of the notes keeps to the window: a note that starts
 * before it or ends after it is cut to it.
 *
 * @returns `start` in seconds from the clip's start on the timeline and the
 *   `duration` that sounds, or `null` when no part of the note is inside.
 */
export function noteInWindow(
  note: Pick<TimedNote, 'start' | 'duration'>,
  clipDuration: number
): { start: number; duration: number } | null {
  const start = Math.max(note.start, 0);
  const duration = Math.min(note.start + note.duration, clipDuration) - start;
  return duration > SHORTEST_SECONDS ? { start, duration } : null;
}
