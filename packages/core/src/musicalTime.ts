/**
 * The tempos and time signatures of a song, by beat, and their rules: what an
 * arrangement owns (`arrangement.musicalTime`) and an engine tells its playout
 * adapter (`PlayoutAdapter.setMusicalTime()`).
 */
import { beatProblem, beatUnits } from './beatTime';
import { meterChangesProblem, type MeterChange } from './meterChanges';
import { shownValue } from './shownValue';
import { isValidTempo } from './utils/tempoMeterRules';

/** How to interpolate tempo from the previous entry to this one.
 *  'step' = instant jump (default). 'linear' = linear ramp.
 *  { type: 'curve', slope } = Möbius-Ease curve (slope 0-1 exclusive). */
export type TempoInterpolation =
  | 'step'
  | 'linear'
  | { readonly type: 'curve'; readonly slope: number };

/** A tempo from `beat` on. */
export interface TempoChange {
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
export interface MusicalTime {
  readonly tempos: readonly TempoChange[];
  readonly meters: readonly MeterChange[];
}

/** Why a tempo cannot be reached this way, or `null`: a slope a curve cannot have, or no interpolation at all. */
export function interpolationProblem(interpolation: unknown): string | null {
  if (interpolation === 'step' || interpolation === 'linear') return null;
  const { type, slope } = (interpolation ?? {}) as { type?: unknown; slope?: unknown };
  if (type !== 'curve') {
    return `interpolation must be 'step', 'linear' or a curve, got ${shownValue(interpolation)}`;
  }
  return typeof slope === 'number' && slope > 0 && slope < 1
    ? null
    : `curve slope must be between 0 and 1 (exclusive), got ${shownValue(slope)}`;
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
  const list = changes as readonly TempoChange[];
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
export function musicalTimeProblem({ tempos, meters }: MusicalTime): string | null {
  const isEmpty = (list: unknown) => Array.isArray(list) && list.length === 0;
  const tempo = isEmpty(tempos) ? null : tempoChangesProblem(tempos);
  if (tempo !== null) return `tempos: ${tempo}`;
  const meter = isEmpty(meters) ? null : meterChangesProblem(meters);
  return meter === null ? null : `meters: ${meter}`;
}
