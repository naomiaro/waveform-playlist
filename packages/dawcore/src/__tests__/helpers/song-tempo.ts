import { tempoOf } from '@waveform-playlist/core';
import type { SongTempo, TempoChange } from '@waveform-playlist/core';

/** `bpm` from the start, and each later tempo from its beat on. */
export const temposOf = (bpm: number, ...later: readonly [beat: number, bpm: number][]) =>
  [{ beat: 0, bpm }, ...later.map(([beat, next]) => ({ beat, bpm: next }))] as TempoChange[];

/** The tempo of a song with `temposOf` these: what a fake editor gives. */
export const songTempo = (...given: Parameters<typeof temposOf>): SongTempo =>
  tempoOf({ tempos: temposOf(...given) });
