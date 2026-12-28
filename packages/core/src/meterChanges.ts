/** The time signatures of a song, by beat: their rules, and where their bars are. */

import { BEAT_UNITS_PER_QUARTER, beatOfUnits, beatProblem, beatUnits } from './beatTime';
import { meterProblem } from './utils/tempoMeterRules';

/** A time signature from `beat` on. */
export interface MeterChange {
  /** Where it begins, in quarter notes: a bar line of the time signature before it. */
  readonly beat: number;
  readonly numerator: number;
  readonly denominator: number;
}

/** A whole number for every time signature: a 32nd note is 40,320 units. */
const barUnits = ({ numerator, denominator }: MeterChange): number =>
  (numerator * 4 * BEAT_UNITS_PER_QUARTER) / denominator;

function changeProblem(change: unknown, index: number): string | null {
  if (typeof change !== 'object' || change === null) {
    return `entry ${index} is not a time signature`;
  }
  const { beat, numerator, denominator } = change as Record<string, unknown>;
  const problem = beatProblem(beat) ?? meterProblem(numerator, denominator, BEAT_UNITS_PER_QUARTER);
  return problem === null ? null : `entry ${index}: ${problem}`;
}

/**
 * Why `changes` is not a list of a song's time signatures, or `null` when it is
 * one: at least one, the first at beat 0, each later one on a bar line of the
 * one before it. Nothing is sorted or moved.
 */
export function meterChangesProblem(changes: unknown): string | null {
  if (!Array.isArray(changes) || changes.length === 0) {
    return 'a list of time signatures needs at least one entry, the first at beat 0';
  }
  // By index: `map` and `find` pass over the holes of a sparse array.
  for (let index = 0; index < changes.length; index++) {
    const problem = changeProblem(changes[index], index);
    if (problem !== null) return problem;
  }
  const list = changes as readonly MeterChange[];
  if (beatUnits(list[0].beat) !== 0) {
    return `the first entry must be at beat 0, got ${list[0].beat}`;
  }
  for (let index = 1; index < list.length; index++) {
    const before = list[index - 1];
    const { beat } = list[index];
    const units = beatUnits(beat) - beatUnits(before.beat);
    if (units <= 0) {
      return `entry ${index} (beat ${beat}) must come after entry ${index - 1} (beat ${before.beat})`;
    }
    if (units % barUnits(before) !== 0) {
      return (
        `entry ${index} (beat ${beat}) is not on a bar line of the ` +
        `${before.numerator}/${before.denominator} before it (a bar is ${beatOfUnits(barUnits(before))} beats)`
      );
    }
  }
  return null;
}

/** The unit where bar `bar` (from 0) begins. An empty list is 4/4. */
export function barStartUnits(bar: number, meters: readonly MeterChange[]): number {
  const [first = { beat: 0, numerator: 4, denominator: 4 }, ...later] = meters;
  let meter = first;
  let firstBar = 0;
  for (const next of later) {
    const bars = (beatUnits(next.beat) - beatUnits(meter.beat)) / barUnits(meter);
    if (firstBar + bars > bar) break;
    firstBar += bars;
    meter = next;
  }
  return beatUnits(meter.beat) + (bar - firstBar) * barUnits(meter);
}
