/** The tempos and time signatures of a song, by beat: their rules, and how they convert. */

import { BEAT_UNITS_PER_QUARTER, beatOfUnits, beatProblem, beatUnits } from './beatTime';
import { meterChangesProblem, type MeterChange } from './meterChanges';
import type { TempoInterpolation } from './musicalTime';
import { shownValue } from './shownValue';
import { TempoMap, interpolationProblem } from './tempoMap';
import { isValidTempo } from './utils/tempoMeterRules';

/** A tempo from `beat` on. */
export interface SongTempoChange {
  /** Where it is reached, in quarter notes from 0. */
  readonly beat: number;
  /** Quarter notes per minute. */
  readonly bpm: number;
  /** How it is reached from the tempo before it. Default: `'step'`. */
  readonly interpolation?: TempoInterpolation;
}

/**
 * Every tempo and time signature that was set, in order, each list from beat 0
 * on. An empty list: nothing was set, which is 120 bpm and 4/4.
 */
export interface SongTime {
  readonly tempos: readonly SongTempoChange[];
  readonly meters: readonly MeterChange[];
}

/** How a song converts between beats and seconds. */
export interface BeatTempo {
  /** Not rounded. The same beat gives the same number, so give it a place's own beat, not a sum. */
  beatToSeconds(beat: number): number;
  /** Not rounded: `beatUnits` puts it on the grid. */
  secondsToBeat(seconds: number): number;
  /** The tempo at a beat; where one jumps, the new one. */
  bpmAt(beat: number): number;
}

function changeProblem(change: unknown, index: number): string | null {
  if (typeof change !== 'object' || change === null) return `entry ${index} is not a tempo`;
  const { beat, bpm, interpolation } = change as Record<string, unknown>;
  const problem =
    beatProblem(beat) ??
    (isValidTempo(bpm) ? null : `bpm must be a finite number above 0, got ${shownValue(bpm)}`) ??
    (interpolation === undefined ? null : interpolationProblem(interpolation));
  return problem === null ? null : `entry ${index}: ${problem}`;
}

/**
 * Why `changes` is not a list of a song's tempos, or `null` when it is one: at
 * least one, the first at beat 0, each later one after the one before it.
 */
export function tempoChangesProblem(changes: unknown): string | null {
  if (!Array.isArray(changes) || changes.length === 0) {
    return 'a list of tempos needs at least one entry, the first at beat 0';
  }
  // By index: `map` and `find` pass over the holes of a sparse array.
  for (let index = 0; index < changes.length; index++) {
    const problem = changeProblem(changes[index], index);
    if (problem !== null) return problem;
  }
  const list = changes as readonly SongTempoChange[];
  if (beatUnits(list[0].beat) !== 0) {
    return `the first entry must be at beat 0, got ${list[0].beat}`;
  }
  for (let index = 1; index < list.length; index++) {
    const [before, { beat }] = [list[index - 1], list[index]];
    if (beatUnits(beat) <= beatUnits(before.beat)) {
      return `entry ${index} (beat ${beat}) must come after entry ${index - 1} (beat ${before.beat})`;
    }
  }
  return null;
}

/** Why a song cannot have these tempos and time signatures, or `null`. An empty list is allowed. */
export function songTimeProblem({ tempos, meters }: SongTime): string | null {
  const isEmpty = (list: unknown) => Array.isArray(list) && list.length === 0;
  const tempo = isEmpty(tempos) ? null : tempoChangesProblem(tempos);
  if (tempo !== null) return `tempos: ${tempo}`;
  const meter = isEmpty(meters) ? null : meterChangesProblem(meters);
  return meter === null ? null : `meters: ${meter}`;
}

/** The tempo of a song. An empty list is 120 bpm. A `RangeError` for tempos that are no list of a song's. */
export function beatTempoOf({ tempos }: Pick<SongTime, 'tempos'>): BeatTempo {
  const problem = tempos.length === 0 ? null : tempoChangesProblem(tempos);
  if (problem !== null) throw new RangeError(`tempos: ${problem}`);
  // The one tempo map, with the units of the beat grid as its ticks.
  const map =
    tempos.length === 0
      ? new TempoMap(BEAT_UNITS_PER_QUARTER)
      : TempoMap.fromTempos(
          BEAT_UNITS_PER_QUARTER,
          tempos.map(({ beat, bpm, interpolation }) => ({
            tick: beatUnits(beat),
            bpm,
            interpolation,
          }))
        );
  return {
    beatToSeconds: (beat) => map.beatsToSeconds(beat),
    secondsToBeat: (seconds) => beatOfUnits(map.secondsToTicksExact(seconds)),
    // On the grid: a hair before a jump is the tempo before it.
    bpmAt: (beat) => map.getTempo(beatUnits(beat)),
  };
}
