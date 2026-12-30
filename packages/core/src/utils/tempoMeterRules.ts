/**
 * The tempo, ppqn and meter rules of both editors, the engine,
 * `@dawcore/transport` and the Tone.js adapter, in one place. A ppqn (ticks
 * per quarter note) is a whole number from 1 to 2^53 - 1. A tempo is from 1 to
 * 1000 bpm. A meter has a whole numerator from 1 to 32 over a power of 2 up to 32, and its beat is a whole number of ticks at the ppqn; a list of meter
 * changes starts at tick 0, increases, and changes only on a bar line of the
 * meter before each change, so every bar starts on a whole tick and bar
 * numbers stay whole.
 */
import type { MeterEntry } from './meterDetection';
import { shownValue } from '../shownValue';

/** The slowest and the fastest tempo of a song (maintainer, 2026-12-28). */
const [MIN_BPM, MAX_BPM] = [1, 1000];

/** The largest numerator and denominator a meter may have. */
const MAX_METER_PART = 32;

function isPowerOfTwo(value: number): boolean {
  return Number.isInteger(value) && value > 0 && (value & (value - 1)) === 0;
}

/**
 * True for a tempo a song can have: a number of quarter notes per minute from 1 to 1000.
 * A `boolean`, not a type guard: it is false for numbers too (a tempo of 0 is a
 * number), and a guard would narrow a `number` to `never` where it is false.
 */
export function isValidTempo(bpm: unknown): boolean {
  return typeof bpm === 'number' && bpm >= MIN_BPM && bpm <= MAX_BPM;
}

/** Why `bpm` is not a tempo of a song (a number from 1 to 1000), or `null` when it is one. */
export function tempoProblem(bpm: unknown): string | null {
  if (isValidTempo(bpm)) return null;
  return `bpm must be a number from ${MIN_BPM} to ${MAX_BPM}, got ${shownValue(bpm)}`;
}

/**
 * True for a ppqn (ticks per quarter note): a whole number from 1 to 2^53 - 1.
 * A `boolean`, not a type guard: it is false for numbers too (a ppqn of 1.5 is a
 * number), and a guard would narrow a `number` to `never` where it is false.
 */
export function isValidPpqn(ppqn: unknown): boolean {
  return typeof ppqn === 'number' && Number.isSafeInteger(ppqn) && ppqn >= 1;
}

/**
 * Why `ppqn` is not a ppqn (a whole number from 1 to 2^53 - 1), or `null`
 * when it is one; a value that is not a number is named with its type.
 */
export function ppqnProblem(ppqn: unknown): string | null {
  return isValidPpqn(ppqn)
    ? null
    : `ppqn must be a whole number from 1 to 2^53 - 1, got ${shownValue(ppqn)}`;
}

/**
 * Why `numerator`/`denominator` is not a meter at `ppqn` ticks per quarter
 * note, or `null` when it is one. A `ppqn` that is not a whole number from 1 to 2^53 - 1
 * is a problem too.
 */
export function meterProblem(
  numerator: unknown,
  denominator: unknown,
  ppqn: number
): string | null {
  const ppqnIssue = ppqnProblem(ppqn);
  if (ppqnIssue !== null) return ppqnIssue;
  if (
    typeof numerator !== 'number' ||
    !Number.isInteger(numerator) ||
    numerator < 1 ||
    numerator > MAX_METER_PART
  ) {
    return `numerator must be a whole number from 1 to ${MAX_METER_PART}, got ${shownValue(numerator)}`;
  }
  if (
    typeof denominator !== 'number' ||
    !isPowerOfTwo(denominator) ||
    denominator > MAX_METER_PART
  ) {
    return `denominator must be a power of 2 from 1 to ${MAX_METER_PART}, got ${shownValue(denominator)}`;
  }
  if (!Number.isInteger((ppqn * 4) / denominator)) {
    return `a beat at ppqn ${ppqn} with denominator ${denominator} is not a whole number of ticks`;
  }
  return null;
}

function ticksPerBarOf(entry: MeterEntry, ppqn: number): number {
  return (entry.numerator * ppqn * 4) / entry.denominator;
}

function entryProblem(entry: unknown, index: number, ppqn: number): string | null {
  if (typeof entry !== 'object' || entry === null) return `entry ${index} is not a meter entry`;
  const { tick, numerator, denominator } = entry as Record<string, unknown>;
  if (typeof tick !== 'number' || !Number.isSafeInteger(tick) || tick < 0) {
    return `entry ${index}: tick must be a whole number from 0 to 2^53 - 1, got ${shownValue(tick)}`;
  }
  const meter = meterProblem(numerator, denominator, ppqn);
  return meter === null ? null : `entry ${index}: ${meter}`;
}

/**
 * Why `entries` is not a list of meter changes at `ppqn`, or `null` when it is
 * one: at least one entry, each a valid meter (`meterProblem`), the first at
 * tick 0, ticks strictly increasing, and each later entry on a bar line of the
 * entry before it. Nothing is sorted or moved: a list that needs either is
 * refused.
 */
export function meterEntriesProblem(entries: unknown, ppqn: number): string | null {
  if (!Array.isArray(entries) || entries.length === 0) {
    return 'a meter list needs at least one entry, the first at tick 0';
  }
  const ppqnIssue = ppqnProblem(ppqn);
  if (ppqnIssue !== null) return ppqnIssue;
  for (let index = 0; index < entries.length; index++) {
    const problem = entryProblem(entries[index], index, ppqn);
    if (problem !== null) return problem;
  }
  const list = entries as readonly MeterEntry[];
  if (list[0].tick !== 0) return `the first entry must be at tick 0, got ${list[0].tick}`;
  for (let index = 1; index < list.length; index++) {
    const previous = list[index - 1];
    const { tick } = list[index];
    if (!(tick > previous.tick)) {
      return `entry ${index} (tick ${tick}) must come after entry ${index - 1} (tick ${previous.tick})`;
    }
    const bar = ticksPerBarOf(previous, ppqn);
    if ((tick - previous.tick) % bar !== 0) {
      return (
        `entry ${index} (tick ${tick}) is not on a bar line of the ` +
        `${previous.numerator}/${previous.denominator} before it (a bar is ${bar} ticks)`
      );
    }
  }
  return null;
}
