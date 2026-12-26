/**
 * The tempos and time signatures between two engines on an arrangement.
 * While an engine plays, its adapter has them. When the engine lets go of the
 * adapter they are kept here, for the arrangement whose clips are on their
 * beats, and the adapter of the next engine gets them.
 *
 * An adapter without `musicalTime` is given one tempo for the whole timeline,
 * with `setTempo(bpm)`: it need not take a tempo at a tick.
 *
 * What the app sets on an arrangement that nothing plays
 * (`arrangement.setMusicalTime()`) is asked for: it goes over what the app has
 * set on the next engine's adapter. What an engine left does not.
 *
 * All of it is on the arrangement object (`TempoHost`), not in this module: an
 * arrangement can be played by an engine of another copy of this package.
 */

import {
  isPositiveFinite,
  isValidTempo,
  meterEntriesProblem,
  shownValue,
  type MusicalTime,
} from '@waveform-playlist/core';
import { rescaleTick } from './arrangement/ticks';
import { checkedMusicalTime } from './checkedMusicalTime';
import { freezeTimeInDevelopment } from './arrangement/devFreeze';
import type { PlayoutAdapter } from './types';

export const DEFAULT_BPM = 120;

/** A beat past every clip: a tempo that is not there from the first beat to
 *  this one puts it at another time, unless two others cancel out. Only for an
 *  adapter whose tempos cannot be read. */
const FAR_BEAT = 2 ** 23;

const NOTHING_SET: MusicalTime = { tempos: [], meters: [] };

/** A list, and the ppqn its ticks are counted in; `null`: in the first engine's. */
interface Counted<T> {
  readonly ppqn: number | null;
  readonly list: T;
}

/** Each list on its own: one can be set on an engine that rounded the other. */
interface KeptTime {
  readonly tempos: Counted<MusicalTime['tempos']>;
  readonly meters: Counted<MusicalTime['meters']>;
}

/** An engine as this file sees it: what it plays through, and at which tempo now. */
export interface TempoPlayer {
  readonly adapter: PlayoutAdapter | null;
  readonly ppqn: number;
  readonly bpm: () => number;
  /** Play at `time`, which is checked already, or throw and change nothing. */
  readonly setMusicalTime: (time: MusicalTime) => void;
}

/** What an arrangement holds for this file. */
export interface TempoHold {
  readonly kept?: KeptTime;
  /** The engine that plays the arrangement, until it is disposed or another one
   *  is built on it: what its adapter has counts, not what was kept. */
  readonly player?: TempoPlayer;
  /** The kept lists the app has asked for since the last engine. */
  readonly asked?: { readonly tempos: boolean; readonly meters: boolean };
}

/** The arrangement, as this file sees it. */
export interface TempoHost {
  tempoHold: TempoHold;
  /** The ppqn its clips' ticks are counted in; `null` before the first engine. */
  readonly tickPpqn: number | null;
  readonly musicalTime: MusicalTime;
}

function hold(host: TempoHost, part: TempoHold): void {
  host.tempoHold = { ...host.tempoHold, ...part };
}

/** The lists an adapter had from an arrangement when its engine let it go, as
 *  JSON, for one that is used again (`keepAdapter`, or a start that failed):
 *  untouched since, they are that arrangement's, not its own. A list that is
 *  left out is its own. */
const releasedTimes = new WeakMap<object, { readonly tempos?: string; readonly meters?: string }>();
/** The same for an adapter without `musicalTime`: its tempo. `null`: one that
 *  does not convert was given a tempo by a start that failed; it may have it. */
const releasedTempos = new WeakMap<object, number | null>();

/** The kept lists an adapter was given, and what it read back then. While it
 *  reads the same, the next engine gets the kept one: a tick counted in another
 *  ppqn is rounded, and an adapter can round a bpm. */
const givenTimes = new WeakMap<
  object,
  { readonly had: MusicalTime; readonly kept: Partial<KeptTime> }
>();

export const isSame = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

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
export function timeOf(adapter: PlayoutAdapter | null): MusicalTime | undefined {
  if (!adapter) return undefined;
  let problem: unknown;
  try {
    const time: unknown = adapter.musicalTime;
    if (time == null) return undefined;
    // A copy: an adapter may change its own list in place.
    if (isMusicalTime(time)) {
      return {
        tempos: time.tempos.map((tempo) => ({ ...tempo })),
        meters: time.meters.map((meter) => ({ ...meter })),
      };
    }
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

/** The same tempos counted in `to` ticks per quarter note. */
function rescaleTempos(
  tempos: MusicalTime['tempos'],
  from: number | null,
  to: number | null
): MusicalTime['tempos'] {
  if (from === null || to === null || from === to) return tempos;
  let last = -1;
  return tempos.map((tempo) => {
    // Never two on one tick: a ramp's end and the jump after it would become
    // one long ramp to the tempo of the jump.
    last = Math.max(last + 1, rescaleTick(tempo.tick, from, to));
    return { ...tempo, tick: last };
  });
}

/** What the adapter of `player` has now is kept for the arrangement. */
function keepMusicalTime(arrangement: TempoHost, player: TempoPlayer): void {
  const { adapter, ppqn } = player;
  const time = timeOf(adapter);
  if (adapter && time) {
    const { had, kept } = givenTimes.get(adapter) ?? { had: NOTHING_SET, kept: {} };
    const { tempos, meters } = time;
    hold(arrangement, {
      kept: {
        tempos: (isSame(had.tempos, tempos) && kept.tempos) || { ppqn, list: tempos },
        meters: (isSame(had.meters, meters) && kept.meters) || { ppqn, list: meters },
      },
    });
    return;
  }
  // Several tempos that this one could not play stay kept for the next adapter.
  const { kept } = arrangement.tempoHold;
  const isAtBpm = playsAt(adapter, ppqn, player.bpm());
  if (kept ? kept.tempos.list.length < 2 && isAtBpm : isAtBpm !== false) {
    keepTempo(arrangement, player, player.bpm());
  }
}

/** `player` plays the arrangement from now on. */
export function setTempoPlayer(arrangement: TempoHost, player: TempoPlayer): void {
  hold(arrangement, { player });
}

/** The engine that plays the arrangement has started: it has what was asked for. */
export function noteStarted(arrangement: TempoHost, ppqn: number): void {
  const { kept } = arrangement.tempoHold;
  hold(arrangement, { asked: undefined, kept: kept && countedIn(kept, ppqn) });
}

/** The ticks that were given before any engine are counted in the first one's `ppqn`. */
function countedIn({ tempos, meters }: KeptTime, ppqn: number): KeptTime {
  return {
    tempos: { ...tempos, ppqn: tempos.ppqn ?? ppqn },
    meters: { ...meters, ppqn: meters.ppqn ?? ppqn },
  };
}

/** An engine lets go of its adapter: what it has is kept, unless another engine plays by now. */
export function releaseMusicalTime(arrangement: TempoHost, player: TempoPlayer): void {
  if (arrangement.tempoHold.player === player) {
    keepMusicalTime(arrangement, player);
    hold(arrangement, { player: undefined });
  }
  const { adapter } = player;
  if (!adapter) return;
  const time = timeOf(adapter);
  if (time) {
    releasedTimes.set(adapter, {
      tempos: JSON.stringify(time.tempos),
      meters: JSON.stringify(time.meters),
    });
  } else releasedTempos.set(adapter, player.bpm());
}

/** What the app itself has set on an adapter: a list that is left out is not the app's. */
export interface OwnTime {
  readonly tempos?: MusicalTime['tempos'];
  readonly meters?: MusicalTime['meters'];
  /** For an adapter without `musicalTime`: the tempo it has, when no arrangement left it. */
  readonly bpm?: number;
}

/** Read before a hand-over, for `noteFailedStart`. */
export function ownTimeOf(adapter: PlayoutAdapter | null, ppqn: number): OwnTime {
  if (!adapter) return {};
  const time = timeOf(adapter);
  if (time) return ownLists(adapter, time);
  const bpm = onlyTempoOf(adapter, ppqn);
  return bpm === releasedTempos.get(adapter) ? {} : { bpm };
}

function ownLists(adapter: PlayoutAdapter, { tempos, meters }: MusicalTime): OwnTime {
  const released = releasedTimes.get(adapter);
  const isTouched =
    (released?.tempos !== undefined && released.tempos !== JSON.stringify(tempos)) ||
    (released?.meters !== undefined && released.meters !== JSON.stringify(meters));
  const isOwn = (list: 'tempos' | 'meters') => isTouched || released?.[list] === undefined;
  return {
    ...(tempos.length > 0 && isOwn('tempos') && { tempos }),
    ...(meters.length > 0 && isOwn('meters') && { meters }),
  };
}

/**
 * An engine did not start on `adapter`, which had `own` before. Whatever else
 * it has now came from that start, and the next one replaces it.
 */
export function noteFailedStart(adapter: PlayoutAdapter | null, ppqn: number, own: OwnTime): void {
  if (!adapter) return;
  const time = timeOf(adapter);
  if (time) {
    releasedTimes.set(adapter, {
      ...(!isSame(time.tempos, own.tempos) && { tempos: JSON.stringify(time.tempos) }),
      ...(!isSame(time.meters, own.meters) && { meters: JSON.stringify(time.meters) }),
    });
    return;
  }
  let bpm: number | null | undefined = null;
  try {
    if (adapter.ticksToSeconds) bpm = onlyTempoOf(adapter, ppqn);
  } catch {
    // The caller throws what failed the start: that is the error to see.
  }
  if (bpm === undefined) return;
  // Its own is no arrangement's, also when the engine has let go of it by now.
  if (bpm === own.bpm) releasedTempos.delete(adapter);
  else releasedTempos.set(adapter, bpm);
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
  arrangement: TempoHost,
  { adapter, ppqn }: TempoPlayer,
  bpm: number,
  tick?: number
): void {
  const meters = arrangement.tempoHold.kept?.meters ?? { ppqn, list: NOTHING_SET.meters };
  const isOnlyTempo = playsAt(adapter, ppqn, bpm) ?? !tick;
  const tempos = isOnlyTempo ? [{ tick: 0, bpm }] : [];
  hold(arrangement, { kept: { tempos: { ppqn, list: tempos }, meters } });
}

/** Whether several tempos are kept that the adapter now playing could not be given. */
export function keepsSeveralTempos(arrangement: TempoHost): boolean {
  return (arrangement.tempoHold.kept?.tempos.list.length ?? 0) > 1;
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
 * return the tempo the timeline then starts with. An adapter that throws on it
 * stops the build; what is kept stays kept for the next one.
 */
export function handOverMusicalTime(
  arrangement: TempoHost,
  adapter: PlayoutAdapter | null,
  ppqn: number
): number {
  // An engine that was not disposed: its clips are on the beats of its adapter.
  const before = arrangement.tempoHold.player;
  if (before) keepMusicalTime(arrangement, before);
  const { kept } = arrangement.tempoHold;
  const own = timeOf(adapter);
  const { asked } = arrangement.tempoHold;
  if (!adapter || !own) return takeKept(adapter, ppqn, arrangement.tempoHold);
  if (kept) giveMusicalTime(adapter, own, ppqn, kept, asked);
  return firstTempoOf(adapter) ?? DEFAULT_BPM;
}

/** A list the app has set on the adapter stays, unless it asked the arrangement
 *  for one; the arrangement's takes the place of the other. */
function giveMusicalTime(
  adapter: PlayoutAdapter,
  own: MusicalTime,
  ppqn: number,
  kept: KeptTime,
  asked: TempoHold['asked']
): void {
  const apps = ownLists(adapter, own);
  const tempos = rescaleTempos(kept.tempos.list, kept.tempos.ppqn, ppqn);
  const meters = metersIn(ppqn, kept.meters);
  const counted = countedIn(kept, ppqn);
  const next: MusicalTime = {
    tempos: (!asked?.tempos && apps.tempos) || tempos,
    meters: (!asked?.meters && apps.meters) || meters,
  };
  if (!isSame(next.tempos, own.tempos) || !isSame(next.meters, own.meters)) {
    adapter.musicalTime = next;
  }
  givenTimes.set(adapter, {
    had: timeOf(adapter) ?? NOTHING_SET,
    kept: {
      ...(next.tempos === tempos && { tempos: counted.tempos }),
      ...(next.meters === meters && { meters: counted.meters }),
    },
  });
}

/** What `arrangement.musicalTime` is: what plays it has, else what is kept for the next engine. */
export function musicalTimeOf({ tempoHold, tickPpqn }: TempoHost): MusicalTime {
  const { kept, player } = tempoHold;
  const time = timeOf(player?.adapter ?? null);
  if (time) return freezeTimeInDevelopment(time);
  const to = player?.ppqn ?? tickPpqn;
  const meters = kept?.meters.list.map((meter) => ({
    ...meter,
    tick: to === null ? meter.tick : rescaleTick(meter.tick, kept.meters.ppqn ?? to, to),
  }));
  return freezeTimeInDevelopment({
    tempos: player ? playedTempo(player, kept) : temposIn(to, kept),
    meters: meters ?? [],
  });
}

function temposIn(ppqn: number | null, kept: KeptTime | undefined): MusicalTime['tempos'] {
  return kept ? rescaleTempos(kept.tempos.list, kept.tempos.ppqn, ppqn) : [];
}

/** For a player whose tempos cannot be read: the one it plays. */
function playedTempo({ bpm, ppqn }: TempoPlayer, kept: KeptTime | undefined) {
  const tempos = temposIn(ppqn, kept);
  return tempos.length === 1 && tempos[0].bpm === bpm() ? tempos : [{ tick: 0, bpm: bpm() }];
}

/** Whether nothing is heard or drawn elsewhere: an empty list is 120 bpm or 4/4. */
export function playsSame(a: MusicalTime, b: MusicalTime): boolean {
  return isSame(played(a), played(b));
}

function played({ tempos, meters }: MusicalTime) {
  const list = tempos.length > 0 ? tempos : [{ tick: 0, bpm: DEFAULT_BPM }];
  return [
    list.map(({ tick, bpm, interpolation }) => [tick, bpm, (tick > 0 && interpolation) || 'step']),
    meters.length > 0
      ? meters.map(({ tick, numerator, denominator }) => [tick, numerator, denominator])
      : [[0, 4, 4]],
  ];
}

/** Keep `time`, which the app has set. */
export function keepAsked(
  arrangement: TempoHost,
  { tempos, meters }: MusicalTime,
  ppqn: number | null
): void {
  hold(arrangement, { kept: { tempos: { ppqn, list: tempos }, meters: { ppqn, list: meters } } });
}

/** `arrangement.setMusicalTime()`: ask the engine that plays, or keep it for the next one. */
export function requestMusicalTime(arrangement: TempoHost, passed: MusicalTime): void {
  const { player } = arrangement.tempoHold;
  const ppqn = player?.ppqn ?? arrangement.tickPpqn;
  const time = checkedMusicalTime(passed, ppqn);
  if (player) {
    player.setMusicalTime(time);
    return;
  }
  // A list that is passed as it was read is not asked for:
  // `{ ...arrangement.musicalTime, meters }` asks for the meters alone.
  const { asked } = arrangement.tempoHold;
  const had = arrangement.musicalTime;
  const isAsked = (name: 'tempos' | 'meters') =>
    time[name].length > 0 && (!!asked?.[name] || passed[name] !== had[name]);
  const next = { tempos: isAsked('tempos'), meters: isAsked('meters') };
  keepAsked(arrangement, time, ppqn);
  hold(arrangement, { asked: next });
}

function metersIn(ppqn: number, kept: KeptTime['meters']): MusicalTime['meters'] {
  const meters = kept.list.map((meter) => ({
    ...meter,
    tick: rescaleTick(meter.tick, kept.ppqn ?? ppqn, ppqn),
  }));
  const problem = meters.length > 0 ? meterEntriesProblem(meters, ppqn) : null;
  if (problem === null) return meters;
  console.warn(
    '[waveform-playlist/engine] EditorEngine: the time signatures of the arrangement ' +
      `cannot be counted at the adapter's ppqn ${ppqn} and are left out: ${problem}`
  );
  return [];
}

/** `takeTempo`, with what the app asked the arrangement for. */
function takeKept(adapter: PlayoutAdapter | null, ppqn: number, { kept, asked }: TempoHold) {
  const meter = asked?.meters && kept ? metersIn(ppqn, kept.meters)[0] : undefined;
  if (meter) adapter?.setMeter?.(meter.numerator, meter.denominator);
  if (asked?.tempos && kept && kept.tempos.list.length > 1) {
    console.warn(
      '[waveform-playlist/engine] EditorEngine: this engine plays one tempo, and the arrangement ' +
        `has ${kept.tempos.list.length}: they are kept for an adapter with musicalTime`
    );
  }
  return takeTempo(adapter, ppqn, kept?.tempos.list, asked?.tempos);
}

/**
 * The one tempo there was, for an adapter without `musicalTime`: 120 bpm after
 * several, and `undefined` for an arrangement no engine has played. A tempo the
 * adapter has of its own stays.
 */
function takeTempo(
  adapter: PlayoutAdapter | null,
  ppqn: number,
  tempos: MusicalTime['tempos'] | undefined,
  isAsked = false
): number {
  const released = adapter ? releasedTempos.get(adapter) : undefined;
  const own = adapter?.ticksToSeconds ? onlyTempoOf(adapter, ppqn) : (released ?? DEFAULT_BPM);
  // Several of its own: they stay, and what the timeline starts with is not known.
  if (own === undefined) return DEFAULT_BPM;
  const hasOwnTempo = own !== DEFAULT_BPM && own !== released;
  if (hasOwnTempo && !isAsked) return own;
  const bpm = tempos === undefined ? own : tempos.length === 1 ? tempos[0].bpm : DEFAULT_BPM;
  // One that may have another tempo than it is known to have is told.
  if (bpm === own && released !== null) return bpm;
  if (adapter?.setTempo?.(bpm) === false) return own;
  // One that converts and has not taken it plays on at its own.
  return playsAt(adapter, ppqn, bpm) === false ? own : bpm;
}
