import { useState } from 'react';
import { createArrangement } from '@waveform-playlist/engine';
import type { Arrangement, LoadMidiSource, LoadSource } from '@waveform-playlist/engine';
import type { NewTrack, MusicalTime } from '@waveform-playlist/core';

export interface UseCreateArrangementOptions {
  /**
   * The first tempos and time signatures. Change them later with
   * `arrangement.setMusicalTime()`. Default: none set, 120 bpm and 4/4.
   */
  musicalTime?: MusicalTime;
  /** How a clip's source is fetched and decoded. Nothing is fetched until a decode context is attached. */
  loadSource?: LoadSource;
  /**
   * How a MIDI file that a clip names (`{ kind: 'midi', id, src, midiTrack }`)
   * becomes notes: `loadMidiSource` of `@dawcore/midi`. Without it such a clip
   * fails with an error that says so.
   */
  loadMidiSource?: LoadMidiSource;
  /** How many undo steps the arrangement keeps. */
  undoLimit?: number;
  /** The total time one load of a source may take, in milliseconds. Default: no limit. */
  sourceTimeout?: number;
  /**
   * How long a load may go without receiving data, in milliseconds. Default:
   * 30000; `Infinity` for no limit. Applied by the default loader.
   */
  sourceStallTimeout?: number;
}

/**
 * Create the `Arrangement` that owns a multitrack editor's tracks, one per
 * component instance. Returns the same arrangement on every render.
 *
 * `init` and `options` are read once, on the first render; a later render
 * with other values changes nothing. An initializer that throws (a track
 * with a wrong kind, a duplicate track id, two clips with one id), a
 * `musicalTime` that cannot be played, or a limit that is neither `undefined`
 * nor `null` and is not a number above 0 throws out of the render, to the
 * nearest error boundary.
 *
 * Under StrictMode React calls the initializer twice and keeps one result;
 * neither arrangement fetches anything, because none has a decode context.
 */
export function useCreateArrangement(
  init?: () => readonly NewTrack[],
  options?: UseCreateArrangementOptions
): Arrangement {
  // Only the documented options: a stray `tracks` key (plain JS) must not
  // replace what the initializer returns.
  const [arrangement] = useState(() =>
    createArrangement({
      tracks: init?.(),
      musicalTime: options?.musicalTime,
      loadSource: options?.loadSource,
      loadMidiSource: options?.loadMidiSource,
      undoLimit: options?.undoLimit,
      sourceTimeout: options?.sourceTimeout,
      sourceStallTimeout: options?.sourceStallTimeout,
    })
  );
  return arrangement;
}
