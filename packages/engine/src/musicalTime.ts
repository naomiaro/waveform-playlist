/**
 * The tempos and time signatures between two engines on an arrangement.
 * While an engine plays, its adapter has them. When the engine lets go of the
 * adapter they are kept here, for the arrangement whose clips are on their
 * beats, and the adapter of the next engine gets them.
 *
 * An adapter without `musicalTime` is given one tempo for the whole timeline,
 * with `setTempo(bpm)`: it need not take a tempo at a tick.
 */

import { isValidTempo, meterEntriesProblem, type MusicalTime } from '@waveform-playlist/core';
import { rescaleTick } from './arrangement/ticks';
import type { PlayoutAdapter } from './types';

const DEFAULT_BPM = 120;

/** A beat past every clip: a tempo that is not there from the first beat to
 *  this one puts it at another time. */
const FAR_BEAT = 2 ** 23;

const NOTHING_SET: MusicalTime = { tempos: [], meters: [] };

interface KeptTime {
  readonly ppqn: number;
  readonly time: MusicalTime;
}

type TimedAdapter = PlayoutAdapter & { musicalTime: MusicalTime };

const keptTimes = new WeakMap<object, KeptTime>();

/** What an adapter that was kept (`keepAdapter`) had when its engine let it go:
 *  untouched since, it has the time of that arrangement, not one of its own. */
const releasedTimes = new WeakMap<object, string>();
/** The same for an adapter without `musicalTime`: its tempo. */
const releasedTempos = new WeakMap<object, number>();

function isTimed(adapter: PlayoutAdapter | null): adapter is TimedAdapter {
  return adapter?.musicalTime != null;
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

/** An engine at `bpm` lets go of its adapter: what it has is kept for the arrangement. */
export function keepMusicalTime(
  arrangement: object,
  adapter: PlayoutAdapter | null,
  ppqn: number,
  bpm: number,
  isAdapterKept: boolean
): void {
  if (!adapter) return;
  if (isTimed(adapter)) {
    const time = adapter.musicalTime;
    keptTimes.set(arrangement, { ppqn, time });
    if (isAdapterKept) releasedTimes.set(adapter, JSON.stringify(time));
    return;
  }
  // Several tempos that this one could not play stay kept for the next adapter.
  const tempos = keptTimes.get(arrangement)?.time.tempos ?? [];
  if (tempos.length < 2 && playsAt(adapter, ppqn, bpm)) keepTempo(arrangement, adapter, ppqn, bpm);
  if (isAdapterKept) releasedTempos.set(adapter, bpm);
}

/** The one tempo `adapter` plays, or `undefined`: it has several, or does not say. */
function onlyTempoOf(adapter: PlayoutAdapter | null, ppqn: number): number | undefined {
  if (!adapter?.ticksToSeconds) return undefined;
  // Without the last bits of the division: 130, not 129.99999999999997.
  const bpm = Number((60 / adapter.ticksToSeconds(ppqn)).toPrecision(12));
  return playsAt(adapter, ppqn, bpm) ? bpm : undefined;
}

/** Whether `adapter` has `bpm` and no other tempo; `undefined` when it does not say. */
function playsAt(adapter: PlayoutAdapter | null, ppqn: number, bpm: number): boolean | undefined {
  if (!adapter?.ticksToSeconds) return undefined;
  const expected = (FAR_BEAT * 60) / bpm;
  return Math.abs(adapter.ticksToSeconds(FAR_BEAT * ppqn) / expected - 1) < 1e-9;
}

/**
 * The engine's tempo is `bpm` now, for an adapter that has no `musicalTime` to
 * read later. `tick` is where it was set, when that was given.
 */
export function keepTempo(
  arrangement: object,
  adapter: PlayoutAdapter | null,
  ppqn: number,
  bpm: number,
  tick?: number
): void {
  if (isTimed(adapter)) return;
  const kept = keptTimes.get(arrangement) ?? { ppqn, time: NOTHING_SET };
  const isOnlyTempo = playsAt(adapter, ppqn, bpm) ?? !tick;
  const tempos = isOnlyTempo ? [{ tick: 0, bpm }] : [];
  keptTimes.set(arrangement, { ...kept, time: { ...kept.time, tempos } });
}

/** Whether `adapter` plays `bpm` from the start already: it need not be told. */
export function hasTempo(adapter: PlayoutAdapter | null, ppqn: number, bpm: number): boolean {
  if (isTimed(adapter)) return firstTempoOf(adapter) === bpm;
  return playsAt(adapter, ppqn, bpm) ?? false;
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
  const kept = keptTimes.get(arrangement);
  if (!isTimed(adapter)) return takeTempo(adapter, ppqn, kept?.time.tempos);
  if (kept) giveMusicalTime(adapter, ppqn, kept);
  return firstTempoOf(adapter);
}

function firstTempoOf(adapter: TimedAdapter): number {
  const bpm = adapter.musicalTime.tempos[0]?.bpm;
  return bpm !== undefined && isValidTempo(bpm) ? bpm : DEFAULT_BPM;
}

/** A list the app has set on the adapter stays; the arrangement's takes the place of the other. */
function giveMusicalTime(adapter: TimedAdapter, ppqn: number, kept: KeptTime): void {
  const own = adapter.musicalTime;
  const had = JSON.stringify(own);
  // Not touched since the engine before let it go: what it has was that arrangement's.
  const isUntouched = releasedTimes.get(adapter) === had;
  const { tempos, meters } = countedIn(ppqn, kept);
  const next: MusicalTime = {
    tempos: isUntouched || own.tempos.length === 0 ? tempos : own.tempos,
    meters: isUntouched || own.meters.length === 0 ? meters : own.meters,
  };
  if (JSON.stringify(next) === had) return;
  try {
    adapter.musicalTime = next;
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
