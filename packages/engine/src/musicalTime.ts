/**
 * The tempos and time signatures between two engines on an arrangement.
 * While an engine plays, its adapter has them. When the engine lets go of the
 * adapter they are kept here, for the arrangement whose clips are on their
 * beats, and the adapter of the next engine gets them.
 *
 * An adapter without `musicalTime` is given one tempo for the whole timeline,
 * with `setTempo(bpm)`: it need not take a tempo at a tick.
 */

import {
  isPositiveFinite,
  isValidTempo,
  meterEntriesProblem,
  shownValue,
  type MusicalTime,
} from '@waveform-playlist/core';
import { rescaleTick } from './arrangement/ticks';
import type { PlayoutAdapter } from './types';

const DEFAULT_BPM = 120;

/** A beat past every clip: a tempo that is not there from the first beat to
 *  this one puts it at another time, unless two others cancel out. Only for an
 *  adapter whose tempos cannot be read. */
const FAR_BEAT = 2 ** 23;

const NOTHING_SET: MusicalTime = { tempos: [], meters: [] };

interface KeptTime {
  readonly ppqn: number;
  readonly time: MusicalTime;
}

/** An engine as this file sees it: what it plays through, and at which tempo now. */
export interface TempoPlayer {
  readonly adapter: PlayoutAdapter | null;
  readonly ppqn: number;
  readonly bpm: () => number;
}

const keptTimes = new WeakMap<object, KeptTime>();
/** The engine that plays an arrangement, until it is disposed or another one
 *  is built on the arrangement: what its adapter has counts, not what was kept. */
const players = new WeakMap<object, TempoPlayer>();

/** What an adapter had when its engine let it go, for one that is kept
 *  (`keepAdapter`): untouched since, it has the time of that arrangement, not
 *  one of its own. */
const releasedTimes = new WeakMap<object, string>();
/** The same for an adapter without `musicalTime`: its tempo. */
const releasedTempos = new WeakMap<object, number>();

/** What an adapter was given of a kept time, for as long as that is all it has:
 *  a tick counted in another ppqn is rounded, and the next engine gets the one
 *  that is not. */
const givenTimes = new WeakMap<object, { readonly had: string; readonly kept: KeptTime }>();

const isTick = (value: unknown): boolean => Number.isInteger(value) && (value as number) >= 0;

/** Whether `value` is the plain data of the type: an adapter's getter can return anything. */
function isMusicalTime(value: unknown): value is MusicalTime {
  const { tempos, meters } = Object(value) as Partial<MusicalTime>;
  return (
    Array.isArray(tempos) &&
    Array.isArray(meters) &&
    tempos.every(
      (tempo, i) =>
        isTick(tempo?.tick) &&
        isValidTempo(tempo.bpm) &&
        (i === 0 ? tempo.tick === 0 : tempo.tick > tempos[i - 1].tick)
    ) &&
    meters.every(
      (meter, i) =>
        isTick(meter?.tick) &&
        (i === 0 || meter.tick > meters[i - 1].tick) &&
        isPositiveFinite(meter.numerator) &&
        isPositiveFinite(meter.denominator)
    )
  );
}

/** Adapters whose `musicalTime` was named as unusable: one warning each. */
const warnedAdapters = new WeakSet<object>();

/** What `adapter` says it has; `undefined` for one without `musicalTime`, or whose is not usable. */
function timeOf(adapter: PlayoutAdapter | null): MusicalTime | undefined {
  if (!adapter) return undefined;
  let problem: unknown;
  try {
    const time: unknown = adapter.musicalTime;
    if (time == null) return undefined;
    if (isMusicalTime(time)) return time;
    problem = shownValue(time);
  } catch (error) {
    problem = error;
  }
  if (!warnedAdapters.has(adapter)) {
    warnedAdapters.add(adapter);
    console.warn(
      "[waveform-playlist/engine] EditorEngine: the adapter's musicalTime is not a list of tempos " +
        'and one of time signatures, each in tick order; it is used as an adapter without one:',
      problem
    );
  }
  return undefined;
}

/** The same musical time counted in `to` ticks per quarter note. */
export function rescaleMusicalTime(time: MusicalTime, from: number, to: number): MusicalTime {
  if (from === to) return time;
  let last = -1;
  return {
    tempos: time.tempos.map((tempo) => {
      // Never two on one tick: a ramp's end and the jump after it would become
      // one long ramp to the tempo of the jump.
      last = Math.max(last + 1, rescaleTick(tempo.tick, from, to));
      return { ...tempo, tick: last };
    }),
    meters: time.meters.map((meter) => ({ ...meter, tick: rescaleTick(meter.tick, from, to) })),
  };
}

/** What the adapter of `player` has now is kept for the arrangement. */
function keepMusicalTime(arrangement: object, player: TempoPlayer): void {
  const { adapter, ppqn } = player;
  const time = timeOf(adapter);
  if (adapter && time) {
    const given = givenTimes.get(adapter);
    const isAsGiven = given !== undefined && given.had === JSON.stringify(time);
    keptTimes.set(arrangement, isAsGiven ? given.kept : { ppqn, time });
    return;
  }
  // Several tempos that this one could not play stay kept for the next adapter.
  const kept = keptTimes.get(arrangement);
  const isAtBpm = playsAt(adapter, ppqn, player.bpm());
  if (kept ? kept.time.tempos.length < 2 && isAtBpm : isAtBpm !== false) {
    keepTempo(arrangement, player, player.bpm());
  }
}

/** `player` plays the arrangement from now on. */
export function setTempoPlayer(arrangement: object, player: TempoPlayer): void {
  players.set(arrangement, player);
}

/** An engine lets go of its adapter: what it has is kept, unless another engine plays by now. */
export function releaseMusicalTime(arrangement: object, player: TempoPlayer): void {
  if (players.get(arrangement) === player) {
    keepMusicalTime(arrangement, player);
    players.delete(arrangement);
  }
  const { adapter } = player;
  if (!adapter) return;
  const time = timeOf(adapter);
  if (time) releasedTimes.set(adapter, JSON.stringify(time));
  else releasedTempos.set(adapter, player.bpm());
}

/** The one tempo `adapter` plays, or `undefined`: it has several, or does not say. */
function onlyTempoOf(adapter: PlayoutAdapter | null, ppqn: number): number | undefined {
  if (!adapter?.ticksToSeconds) return undefined;
  // Without the last bits of the division: 130, not 129.99999999999997.
  const bpm = Number((60 / adapter.ticksToSeconds(ppqn)).toPrecision(12));
  return playsAt(adapter, ppqn, bpm) ? bpm : undefined;
}

/** Whether `adapter` has `bpm` and no other tempo; `undefined` when it does not say. */
export function playsAt(
  adapter: PlayoutAdapter | null,
  ppqn: number,
  bpm: number
): boolean | undefined {
  if (!adapter?.ticksToSeconds) return undefined;
  const tempos = timeOf(adapter)?.tempos ?? [];
  if (tempos.length > 1) return tempos.every((tempo) => tempo.bpm === bpm);
  const expected = (FAR_BEAT * 60) / bpm;
  return Math.abs(adapter.ticksToSeconds(FAR_BEAT * ppqn) / expected - 1) < 1e-9;
}

/**
 * The tempo of `player` is `bpm` now, for an adapter that has no `musicalTime`
 * to read later. `tick` is where it was set, when that was given.
 */
export function keepTempo(
  arrangement: object,
  { adapter, ppqn }: TempoPlayer,
  bpm: number,
  tick?: number
): void {
  const kept = keptTimes.get(arrangement) ?? { ppqn, time: NOTHING_SET };
  const isOnlyTempo = playsAt(adapter, ppqn, bpm) ?? !tick;
  const tempos = isOnlyTempo ? [{ tick: 0, bpm }] : [];
  keptTimes.set(arrangement, { ...kept, time: { ...kept.time, tempos } });
}

/** Whether several tempos are kept that the adapter now playing could not be given. */
export function keepsSeveralTempos(arrangement: object): boolean {
  return (keptTimes.get(arrangement)?.time.tempos.length ?? 0) > 1;
}

/** The first tempo in `musicalTime`; `undefined` when none was set, or it has no `musicalTime`. */
export function firstTempoOf(adapter: PlayoutAdapter | null): number | undefined {
  return timeOf(adapter)?.tempos[0]?.bpm;
}

/** Whether `adapter` plays `bpm` from the start already: it need not be told. */
export function hasTempo(adapter: PlayoutAdapter | null, ppqn: number, bpm: number): boolean {
  const first = firstTempoOf(adapter);
  return first === undefined ? (playsAt(adapter, ppqn, bpm) ?? false) : first === bpm;
}

/**
 * Give the adapter of a new engine what the arrangement was left at, and
 * return the tempo the timeline then starts with.
 */
export function handOverMusicalTime(
  arrangement: object,
  adapter: PlayoutAdapter | null,
  ppqn: number
): number {
  // An engine that was not disposed: its clips are on the beats of its adapter.
  const before = players.get(arrangement);
  if (before) keepMusicalTime(arrangement, before);
  const kept = keptTimes.get(arrangement);
  const own = timeOf(adapter);
  if (!adapter || !own) return takeTempo(adapter, ppqn, kept?.time.tempos);
  if (kept) giveMusicalTime(adapter, own, ppqn, kept);
  return firstTempoOf(adapter) ?? DEFAULT_BPM;
}

/** A list the app has set on the adapter stays; the arrangement's takes the place of the other. */
function giveMusicalTime(
  adapter: PlayoutAdapter,
  own: MusicalTime,
  ppqn: number,
  kept: KeptTime
): void {
  const had = JSON.stringify(own);
  // Not touched since the engine before let it go: what it has was that arrangement's.
  const isUntouched = releasedTimes.get(adapter) === had;
  const { tempos, meters } = countedIn(ppqn, kept);
  const next: MusicalTime = {
    tempos: isUntouched || own.tempos.length === 0 ? tempos : own.tempos,
    meters: isUntouched || own.meters.length === 0 ? meters : own.meters,
  };
  try {
    if (JSON.stringify(next) !== had) adapter.musicalTime = next;
    const isAllOfIt = next.tempos === tempos && next.meters.length === kept.time.meters.length;
    if (isAllOfIt && next.meters === meters) {
      givenTimes.set(adapter, { had: JSON.stringify(timeOf(adapter)), kept });
    }
  } catch (error) {
    console.warn(
      '[waveform-playlist/engine] EditorEngine: the adapter did not take the tempos and time ' +
        'signatures of the engine before it; it plays at its own:',
      error
    );
  }
}

function countedIn(ppqn: number, kept: KeptTime): MusicalTime {
  const time = rescaleMusicalTime(kept.time, kept.ppqn, ppqn);
  const problem = time.meters.length > 0 ? meterEntriesProblem(time.meters, ppqn) : null;
  if (problem === null) return time;
  console.warn(
    '[waveform-playlist/engine] EditorEngine: the time signatures of the engine before it ' +
      `cannot be counted at the adapter's ppqn ${ppqn} and are left out: ${problem}`
  );
  return { ...time, meters: [] };
}

/**
 * The one tempo there was, for an adapter without `musicalTime`: 120 bpm after
 * several, and `undefined` for an arrangement no engine has played. A tempo the
 * adapter has of its own stays.
 */
function takeTempo(
  adapter: PlayoutAdapter | null,
  ppqn: number,
  tempos: MusicalTime['tempos'] | undefined
): number {
  const released = adapter ? releasedTempos.get(adapter) : undefined;
  const own = adapter?.ticksToSeconds ? onlyTempoOf(adapter, ppqn) : (released ?? DEFAULT_BPM);
  // Several of its own: they stay, and what the timeline starts with is not known.
  if (own === undefined) return DEFAULT_BPM;
  const hasOwnTempo = own !== DEFAULT_BPM && own !== released;
  if (tempos === undefined || hasOwnTempo) return own;
  const bpm = tempos.length === 1 ? tempos[0].bpm : DEFAULT_BPM;
  if (bpm === own) return bpm;
  try {
    if (adapter?.setTempo?.(bpm) === false) return own;
    // One that converts and has not taken it plays on at its own.
    return playsAt(adapter, ppqn, bpm) === false ? own : bpm;
  } catch (error) {
    console.warn(
      `[waveform-playlist/engine] EditorEngine: the adapter did not take the tempo of the engine before it (${bpm} bpm); starting at ${own}:`,
      error
    );
    return own;
  }
}
