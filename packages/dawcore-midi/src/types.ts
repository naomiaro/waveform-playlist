import type { MusicalTime, TrackId } from '@waveform-playlist/core';
import type { MidiMusicalTimeChoice } from './addMidiTracks';

/**
 * Options accepted by `editor.loadMidi(source, options)` on `<daw-editor>`.
 */
export interface MidiLoadOptions {
  /**
   * Timeline position in seconds applied to every created clip (default: 0).
   * Must be a non-negative finite number; `loadMidi` throws RangeError otherwise.
   */
  startTime?: number;
  /**
   * Cancels the call: the fetch of a URL source, the parse, and the
   * `addTrack` waits of the tracks it adds (`<daw-editor>` combines it with
   * the arrangement it plays, so a swap of `editor.arrangement` aborts too).
   * The call rejects with the signal's `reason` (a `DOMException` named
   * `AbortError` by default), and the tracks it added are taken out for
   * good, with no undo step.
   */
  signal?: AbortSignal;
  /**
   * For a URL source: how long the fetch may go without receiving data, in
   * milliseconds (no response yet, or no new bytes). Default 30000;
   * `Infinity` for no limit. A fetch that stalls rejects the call with an
   * `Error` named `'TimeoutError'`, and no tracks are added.
   */
  stallTimeout?: number;
  /**
   * Left out: the tracks the call adds are one undo step (a user's load, #994),
   * and the tempos of the file one of their own before it, in a song that takes
   * them. `false`: no step, for content the page loads itself.
   */
  undoable?: boolean;
  /**
   * Whether the song takes the tempos and time signatures of the file. `'ifUnset'`
   * (default): a song with no tracks takes those it has not set. `'replace'`: any
   * song takes both. `'region'`: any song takes both where the file plays, up to the
   * end of the bar its last note ends in. `'keep'`: none does, and the notes follow the
   * song's tempo.
   */
  musicalTime?: MidiMusicalTimeChoice;
}

/**
 * Result returned from `editor.loadMidi(...)`. All fields are frozen
 * snapshots of what was loaded — treat as immutable.
 */
export interface MidiLoadResult {
  /** IDs of the tracks added (no `<daw-track>` element is created), in MIDI track order. */
  readonly trackIds: readonly TrackId[];
  /**
   * The tempos and time signatures of the file, in quarter notes from its own
   * beginning, whatever the `startTime`. `musicalTime` in the options says whether the song took them.
   */
  readonly musicalTime: MusicalTime;
  /** Where the last note of the file ends, in quarter notes (0 with no notes). */
  readonly durationBeats: number;
  /** Song name from the MIDI header — empty string when not set. */
  readonly name: string;
}
