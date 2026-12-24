import type { TrackId } from '@waveform-playlist/core';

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
   * Whether the call is one undo step for all the tracks it adds (#994).
   * Left out: one step (a user's load). `false`: no step, for content the
   * page loads itself.
   */
  undoable?: boolean;
}

/**
 * Result returned from `editor.loadMidi(...)`. All fields are frozen
 * snapshots of what was loaded — treat as immutable.
 */
export interface MidiLoadResult {
  /** IDs of the tracks added (no `<daw-track>` element is created), in MIDI track order. */
  readonly trackIds: readonly TrackId[];
  /** Tempo from the MIDI header (defaults to 120 if absent). */
  readonly bpm: number;
  /** Time signature [numerator, denominator] (defaults to [4, 4] if absent). */
  readonly timeSignature: readonly [number, number];
  /** Total duration of the loaded MIDI in seconds (max across tracks; 0 if the file has no note-bearing tracks). */
  readonly duration: number;
  /** Song name from the MIDI header — empty string when not set. */
  readonly name: string;
}
