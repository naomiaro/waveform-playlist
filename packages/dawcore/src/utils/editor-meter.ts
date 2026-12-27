/**
 * The editor's meter under core's tempo and meter rules (#1144): what a
 * `timeSignature` or `meterEntries` set from the page becomes, and whether a
 * ppqn fits the meter. Pure; `<daw-editor>`'s accessors call it and do the
 * warning.
 */
import { meterEntriesProblem, meterProblem, shownValue } from '@waveform-playlist/core';
import type { MeterEntry } from '@waveform-playlist/core';

export type TimeSignature = readonly [number, number];

export const DEFAULT_TIME_SIGNATURE: TimeSignature = Object.freeze([4, 4] as const);

/** `[3, 4]` as the time signature a timeline starts with. */
export const meterFrom = ([numerator, denominator]: TimeSignature): MeterEntry => ({
  tick: 0,
  numerator,
  denominator,
});

/** The time signature a timeline starts with: 4/4 when it has none. One object for each list. */
export function firstTimeSignature(meters: readonly MeterEntry[]): TimeSignature {
  const [first] = meters;
  if (!first) return DEFAULT_TIME_SIGNATURE;
  const kept = signatures.get(meters);
  if (kept) return kept;
  const signature = Object.freeze([first.numerator, first.denominator] as const);
  signatures.set(meters, signature);
  return signature;
}
const signatures = new WeakMap<readonly MeterEntry[], TimeSignature>();

/** `meters` counted in ticks of `from`, in ticks of `to`. Read again, it is the same list. */
export function metersIn(
  meters: readonly MeterEntry[],
  from: number,
  to: number
): readonly MeterEntry[] {
  if (from === to) return meters;
  const last = counted.get(meters);
  if (last?.from === from && last.to === to) return last.list;
  const list = Object.freeze(
    meters.map((meter) => Object.freeze({ ...meter, tick: Math.round((meter.tick * to) / from) }))
  );
  counted.set(meters, { from, to, list });
  return list;
}
const counted = new WeakMap<
  readonly MeterEntry[],
  { from: number; to: number; list: readonly MeterEntry[] }
>();

export function sameMeters(
  a: readonly MeterEntry[] | undefined,
  b: readonly MeterEntry[] | undefined
): boolean {
  if (a === b) return true;
  if (!a || !b || a.length !== b.length) return false;
  return a.every(
    ({ tick, numerator, denominator }, i) =>
      tick === b[i].tick && numerator === b[i].numerator && denominator === b[i].denominator
  );
}

/** A value read from the page: the value to keep, or why it is refused. */
export type MeterRead<T> = { value: T } | { problem: string };

/** A `timeSignature` set from the page: `null` and `undefined` are removal (4/4). */
export function readTimeSignature(given: unknown, ppqn: number): MeterRead<TimeSignature> {
  if (given == null) return { value: DEFAULT_TIME_SIGNATURE };
  if (!Array.isArray(given) || given.length !== 2) {
    return { problem: 'a time signature is [numerator, denominator]' };
  }
  const problem = meterProblem(given[0], given[1], ppqn);
  if (problem !== null) return { problem };
  return { value: Object.freeze([given[0], given[1]] as const) };
}

/** A `meterEntries` list set from the page: `null`, `undefined` and an empty
 *  list clear the changes: the first time signature stays. A kept list is a frozen copy. */
export function readMeterEntries(
  given: unknown,
  ppqn: number
): MeterRead<readonly MeterEntry[] | undefined> {
  if (given == null || (Array.isArray(given) && given.length === 0)) return { value: undefined };
  const problem = meterEntriesProblem(given, ppqn);
  if (problem !== null) return { problem };
  const copy = (given as readonly MeterEntry[]).map(({ tick, numerator, denominator }) =>
    Object.freeze({ tick, numerator, denominator })
  );
  return { value: Object.freeze(copy) };
}

/** Why `ppqn` cannot count the time signatures, or `null` when it can. */
export function meterPpqnProblem(ppqn: number, meters: readonly MeterEntry[]): string | null {
  const [first] = meters;
  if (!first) return null;
  const signature = meterProblem(first.numerator, first.denominator, ppqn);
  if (signature !== null) {
    return `timeSignature ${shownValue([first.numerator, first.denominator])}: ${signature}`;
  }
  const entries = meterEntriesProblem(meters, ppqn);
  return entries === null ? null : `meterEntries: ${entries}`;
}
