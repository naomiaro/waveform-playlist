/**
 * The tempos and time signatures of an arrangement, which is their one owner.
 * An engine tells its adapter what they are; nobody asks an adapter.
 */

import {
  BEAT_UNITS_PER_QUARTER,
  TempoMap,
  beatOfUnits,
  beatUnits,
  clipTimeSeconds,
  clipTimeUnits,
  tempoOf,
  type MusicalTime,
  type SongTempo,
} from '@waveform-playlist/core';
import type { MoveWithTempo } from './arrangement/attach';
import { freezeTimeInDevelopment } from './arrangement/devFreeze';
import { beatUnitsAt, timeUnitsAt } from './operations/midiClipOperations';

export const DEFAULT_BPM = 120;

export const NOTHING_SET: MusicalTime = freezeTimeInDevelopment({ tempos: [], meters: [] });

export const isSame = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

/**
 * `time` with each of its lists that says what the one of `now` says being that one:
 * what is worked out from the tempos stays when the time signatures change.
 */
export const withListsOf = (time: MusicalTime, now: MusicalTime): MusicalTime =>
  freezeTimeInDevelopment({
    tempos: isSame(time.tempos, now.tempos) ? now.tempos : time.tempos,
    meters: isSame(time.meters, now.meters) ? now.meters : time.meters,
  });

const songTempos = new WeakMap<MusicalTime, SongTempo>();

/**
 * The tempo an arrangement's edits are judged with. Made once for each
 * `musicalTime` object, since a drag asks at every move.
 */
export function songTempoOf({ musicalTime }: { readonly musicalTime: MusicalTime }): SongTempo {
  const known = songTempos.get(musicalTime);
  if (known) return known;
  const tempo = tempoOf(musicalTime);
  songTempos.set(musicalTime, tempo);
  return tempo;
}

/** The beat of a time that is kept to follow the tempo: one on the grid is that place, and any other is not rounded. */
export function beatAt(tempo: SongTempo, seconds: number): number {
  const units = beatUnitsAt(tempo, seconds);
  return timeUnitsAt(tempo, units) === clipTimeUnits(seconds)
    ? beatOfUnits(units)
    : tempo.secondsToBeat(seconds);
}

/** A tempo that places were put at. */
export interface PlacedTempo {
  readonly time: MusicalTime;
  /** The beats of the places `tempoMove` has put here, by their seconds. */
  readonly beats: Map<number, number>;
}

export const placedTempo = (time: MusicalTime): PlacedTempo => ({ time, beats: new Map() });

/**
 * How a place in seconds that stays on its beat goes from one tempo to another;
 * `null` when none does. On the grid of the clip times, as the clips and the loop:
 * a place there does not leave them, and one that has not moved is the same number.
 * Its beat is kept beside it, or each change would round it again: many of them
 * would take the cursor off its beat.
 */
export function tempoMove(from: PlacedTempo, to: PlacedTempo): MoveWithTempo | null {
  if (isSameTempo(from.time, to.time)) return null;
  const [was, is] = [from, to].map(({ time }) => songTempoOf({ musicalTime: time }));
  return (seconds) => {
    // The end of a play can be `Infinity`.
    if (!Number.isFinite(seconds)) return seconds;
    const beat = from.beats.get(seconds) ?? beatAt(was, seconds);
    const units = clipTimeUnits(is.beatToSeconds(beat));
    const moved = units === clipTimeUnits(seconds) ? seconds : clipTimeSeconds(units);
    to.beats.set(moved, beat);
    return moved;
  };
}

/** The tempos with `bpm` at `beat`, as a list. */
export const temposWith = ({ tempos }: MusicalTime, bpm: number, beat = 0): MusicalTime['tempos'] =>
  TempoMap.fromTempos(BEAT_UNITS_PER_QUARTER, tempos)
    .withTempo(bpm, beatUnits(beat))
    .entries.map(({ tick, bpm, interpolation }) => ({
      beat: beatOfUnits(tick),
      bpm,
      interpolation,
    }));

/** Whether every tempo is where it was: an empty list is 120 bpm. */
export const isSameTempo = (a: MusicalTime, b: MusicalTime): boolean =>
  a === b || isSame(playedTempos(a), playedTempos(b));

/** Whether nothing is heard, drawn or counted elsewhere: an empty list is 120 bpm or 4/4. */
export const playsSame = (a: MusicalTime, b: MusicalTime): boolean =>
  isSameTempo(a, b) && isSame(playedMeters(a), playedMeters(b));

function playedTempos({ tempos }: MusicalTime) {
  const list = tempos.length > 0 ? tempos : [{ beat: 0, bpm: DEFAULT_BPM }];
  return list.map(({ beat, bpm, interpolation }) => [
    beat,
    bpm,
    (beat > 0 && interpolation) || 'step',
  ]);
}

const playedMeters = ({ meters }: MusicalTime) =>
  meters.length > 0
    ? meters.map(({ beat, numerator, denominator }) => [beat, numerator, denominator])
    : [[0, 4, 4]];
