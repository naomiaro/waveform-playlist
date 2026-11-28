/**
 * The part of a MIDI note that sounds inside a clip's window (#838).
 *
 * A MIDI clip is a window on its note list, as an audio clip is a window on
 * its buffer: `offset` (seconds into the notes) to `offset + duration`. A
 * split gives both halves the whole list, each with its own window, so every
 * reader of the notes keeps to the window. This is the rule the scheduled
 * notes (the `Part` events of `MidiToneTrack` and `SoundFontToneTrack`)
 * already follow; a note that starts before the window or ends after it is
 * cut to it.
 *
 * @returns `start` in seconds from the clip's start on the timeline and the
 *   `duration` that sounds, or `null` when no part of the note is inside.
 */
export function noteInWindow(
  note: { time: number; duration: number },
  window: { offset: number; duration: number }
): { start: number; duration: number } | null {
  const start = Math.max(note.time, window.offset);
  const end = Math.min(note.time + note.duration, window.offset + window.duration);
  if (!(end > start)) return null;
  return { start: start - window.offset, duration: end - start };
}
