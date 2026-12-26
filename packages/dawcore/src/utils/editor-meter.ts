/**
 * The editor's meter under core's tempo and meter rules (#1144): what a
 * `timeSignature` or `meterEntries` set from the page becomes, whether a ppqn
 * fits the meter, and what the meter becomes under an adapter's ppqn. Pure;
 * `<daw-editor>`'s setters and `_buildEngine` call it and do the warning.
 */
import { meterEntriesProblem, meterProblem, shownValue } from '@waveform-playlist/core';
import type { MeterEntry } from '@waveform-playlist/core';

export type TimeSignature = readonly [number, number];

export const DEFAULT_TIME_SIGNATURE: TimeSignature = Object.freeze([4, 4] as const);

/** The meter the page has set; a part that is not there (or `null`) is not set. */
export interface PageMeter {
  readonly timeSignature?: TimeSignature | null;
  readonly meterEntries?: readonly MeterEntry[];
}

/** What `timeSignature` and `meterEntries` read. */
export interface ShownMeter {
  readonly timeSignature: TimeSignature;
  readonly meterEntries: readonly MeterEntry[] | undefined;
}

export const isMeterSet = (page: PageMeter): boolean => !!page.timeSignature || !!page.meterEntries;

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

/** `inUse`: the arrangement's meters, or `undefined` while the page's wait for an engine. */
export function shownMeter(page: PageMeter, inUse: readonly MeterEntry[] | undefined): ShownMeter {
  if (!inUse || (page.meterEntries && sameMeters(page.meterEntries, inUse))) {
    return {
      timeSignature: page.timeSignature ?? DEFAULT_TIME_SIGNATURE,
      meterEntries: page.meterEntries,
    };
  }
  const [first] = inUse;
  return {
    timeSignature: first
      ? Object.freeze([first.numerator, first.denominator] as const)
      : DEFAULT_TIME_SIGNATURE,
    meterEntries: inUse.length > 1 ? inUse : undefined,
  };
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
