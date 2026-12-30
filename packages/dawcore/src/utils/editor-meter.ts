/**
 * The editor's time signatures under core's rules (#1144): what a
 * `timeSignature` or `meterEntries` set from the page becomes. Pure;
 * `<daw-editor>`'s accessors call it and do the warning.
 */
import { BEAT_UNITS_PER_QUARTER, meterChangesProblem, meterProblem } from '@waveform-playlist/core';
import type { MeterChange } from '@waveform-playlist/core';

export type TimeSignature = readonly [number, number];

export const DEFAULT_TIME_SIGNATURE: TimeSignature = Object.freeze([4, 4] as const);

/** `[3, 4]` as the time signature a timeline starts with. */
export const meterFrom = ([numerator, denominator]: TimeSignature): MeterChange => ({
  beat: 0,
  numerator,
  denominator,
});

/** The time signature a timeline starts with: 4/4 when it has none. One object for each list. */
export function firstTimeSignature(meters: readonly MeterChange[]): TimeSignature {
  const [first] = meters;
  if (!first) return DEFAULT_TIME_SIGNATURE;
  const kept = signatures.get(meters);
  if (kept) return kept;
  const signature = Object.freeze([first.numerator, first.denominator] as const);
  signatures.set(meters, signature);
  return signature;
}
const signatures = new WeakMap<readonly MeterChange[], TimeSignature>();

export function sameMeters(
  a: readonly MeterChange[] | undefined,
  b: readonly MeterChange[] | undefined
): boolean {
  if (a === b) return true;
  if (!a || !b || a.length !== b.length) return false;
  return a.every(
    ({ beat, numerator, denominator }, i) =>
      beat === b[i].beat && numerator === b[i].numerator && denominator === b[i].denominator
  );
}

/** A value read from the page: the value to keep, or why it is refused. */
export type MeterRead<T> = { value: T } | { problem: string };

/** A `timeSignature` set from the page: `null` and `undefined` are removal (4/4). */
export function readTimeSignature(given: unknown): MeterRead<TimeSignature> {
  if (given == null) return { value: DEFAULT_TIME_SIGNATURE };
  if (!Array.isArray(given) || given.length !== 2) {
    return { problem: 'a time signature is [numerator, denominator]' };
  }
  const problem = meterProblem(given[0], given[1], BEAT_UNITS_PER_QUARTER);
  if (problem !== null) return { problem };
  return { value: Object.freeze([given[0], given[1]] as const) };
}

/** A `meterEntries` list set from the page: `null`, `undefined` and an empty
 *  list clear the changes: the first time signature stays. A kept list is a frozen copy. */
export function readMeterEntries(given: unknown): MeterRead<readonly MeterChange[] | undefined> {
  if (given == null || (Array.isArray(given) && given.length === 0)) return { value: undefined };
  const problem = meterChangesProblem(given);
  if (problem !== null) return { problem };
  const copy = (given as readonly MeterChange[]).map(({ beat, numerator, denominator }) =>
    Object.freeze({ beat, numerator, denominator })
  );
  return { value: Object.freeze(copy) };
}
