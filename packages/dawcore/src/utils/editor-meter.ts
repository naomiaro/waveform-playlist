/**
 * The editor's meter under core's tempo and meter rules (#1144): what a
 * `timeSignature` or `meterEntries` set from the page becomes, whether a ppqn
 * fits the meter, and what the meter becomes under an adapter's ppqn. Pure;
 * `<daw-editor>`'s setters and `_buildEngine` call it and do the warning.
 */
import { meterEntriesProblem, meterProblem } from '@waveform-playlist/core';
import type { MeterEntry } from '@waveform-playlist/core';

export type TimeSignature = readonly [number, number];

export const DEFAULT_TIME_SIGNATURE: TimeSignature = Object.freeze([4, 4] as const);

/** A value read from the page: the value to keep, or why it is refused. */
export type MeterRead<T> = { value: T } | { problem: string };

/** How a refused value is named in a warning. */
export function shownValue(value: unknown): string {
  if (Array.isArray(value)) return '[' + value.map((part) => String(part)).join(', ') + ']';
  return String(value);
}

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
 *  list clear it (`timeSignature` applies). A kept list is a frozen copy. */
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

/** Why the meter cannot be used at `ppqn`, or `null` when it can. */
export function meterPpqnProblem(
  ppqn: number,
  timeSignature: TimeSignature,
  meterEntries: readonly MeterEntry[] | undefined
): string | null {
  const signature = meterProblem(timeSignature[0], timeSignature[1], ppqn);
  if (signature !== null) return `timeSignature ${shownValue(timeSignature)}: ${signature}`;
  if (meterEntries === undefined) return null;
  const entries = meterEntriesProblem(meterEntries, ppqn);
  return entries === null ? null : `meterEntries: ${entries}`;
}

export interface MeterAtPpqn {
  timeSignature: TimeSignature;
  meterEntries: readonly MeterEntry[] | undefined;
  /** One line per part of the meter that was dropped. */
  dropped: string[];
}

/** The meter under an adapter's `ppqn`, which wins: a list that no longer
 *  fits is cleared, and a time signature that no longer fits becomes 4/4
 *  (which every whole ppqn can use). */
export function meterAtAdapterPpqn(
  ppqn: number,
  timeSignature: TimeSignature,
  meterEntries: readonly MeterEntry[] | undefined
): MeterAtPpqn {
  const dropped: string[] = [];
  let entries = meterEntries;
  if (entries !== undefined) {
    const problem = meterEntriesProblem(entries, ppqn);
    if (problem !== null) {
      dropped.push(`meterEntries are cleared (${problem}); timeSignature applies`);
      entries = undefined;
    }
  }
  let signature = timeSignature;
  const problem = meterProblem(signature[0], signature[1], ppqn);
  if (problem !== null) {
    dropped.push(`timeSignature ${shownValue(signature)} becomes 4/4 (${problem})`);
    signature = DEFAULT_TIME_SIGNATURE;
  }
  return { timeSignature: signature, meterEntries: entries, dropped };
}
