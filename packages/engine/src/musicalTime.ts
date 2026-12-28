/**
 * The tempos and time signatures of an arrangement, which is their one owner.
 * An engine tells its adapter what they are; nobody asks an adapter.
 *
 * Each list is kept in the ticks it was given in, with their ppqn, and counted
 * in the ticks of the engine that plays only when it is read: after an engine
 * that counts in fewer ticks the next one has the first ticks again.
 */

import {
  TempoMap,
  clipTimeSeconds,
  clipTimeUnits,
  meterEntriesProblem,
  tempoOf,
  type MusicalTime,
  type SnapTempo,
} from '@waveform-playlist/core';
import type { MoveWithTempo } from './arrangement/attach';
import { rescaleTick } from './arrangement/ticks';
import { freezeTimeInDevelopment } from './arrangement/devFreeze';

export const DEFAULT_BPM = 120;

/** The ticks of an engine that nobody gave a ppqn. */
const DEFAULT_PPQN = 960;

/** A list, and the ppqn its ticks are counted in; `null`: in the first engine's. */
interface Counted<T> {
  readonly ppqn: number | null;
  readonly list: T;
}

/** Each list on its own: one can be set on an engine that rounded the other. */
export interface KeptTime {
  readonly tempos: Counted<MusicalTime['tempos']>;
  readonly meters: Counted<MusicalTime['meters']>;
}

export const NOTHING_SET: KeptTime = {
  tempos: { ppqn: null, list: [] },
  meters: { ppqn: null, list: [] },
};

export const isSame = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

/**
 * `kept` as an engine that counts in `ppqn` plays it; `null`: no engine yet, and
 * both lists are in the ticks they were given in, which are the same (`keptWith`).
 */
export function timeIn({ tempos, meters }: KeptTime, ppqn: number | null): MusicalTime {
  const inTicks = metersIn(meters, ppqn);
  const counted = ppqn ?? tempos.ppqn;
  return freezeTimeInDevelopment({
    ...(counted !== null && { ppqn: counted }),
    tempos: temposIn(tempos, ppqn),
    meters: meterProblemIn(inTicks, ppqn) === null ? inTicks : [],
  });
}

function temposIn({ ppqn: from, list }: KeptTime['tempos'], to: number | null) {
  if (from === null || to === null || from === to) return list;
  let last = -1;
  return list.map((tempo) => {
    // Never two on one tick: a ramp's end and the jump after it would become
    // one long ramp to the tempo of the jump.
    last = Math.max(last + 1, rescaleTick(tempo.tick, from, to));
    return { ...tempo, tick: last };
  });
}

function metersIn({ ppqn: from, list }: KeptTime['meters'], to: number | null) {
  if (from === null || to === null || from === to) return list;
  return list.map((meter) => ({ ...meter, tick: rescaleTick(meter.tick, from, to) }));
}

const meterProblemIn = (meters: MusicalTime['meters'], ppqn: number | null): string | null =>
  meters.length === 0 || ppqn === null ? null : meterEntriesProblem(meters, ppqn);

/** Why the time signatures cannot be counted in `ppqn`, and are left out of `timeIn`. */
export function metersLeftOut({ meters }: KeptTime, ppqn: number | null): string | null {
  return meterProblemIn(metersIn(meters, ppqn), ppqn);
}

/** The ticks that were given before any engine are counted in the first one's `ppqn`. */
export function countedIn({ tempos, meters }: KeptTime, ppqn: number): KeptTime {
  return {
    tempos: { ...tempos, ppqn: tempos.ppqn ?? ppqn },
    meters: { ...meters, ppqn: meters.ppqn ?? ppqn },
  };
}

const countedBy = <T extends { readonly tick: number }>(list: readonly T[], factor: number): T[] =>
  list.map((entry) => ({ ...entry, tick: entry.tick * factor }));

/**
 * Whether two lists are the same, each counted in its own ppqn. In another ppqn
 * only where an engine shows other ticks than the ones that are `kept`: elsewhere
 * nothing is lost by taking the new ones, and without an engine both lists have to
 * be in the same ticks. So a tempo asked for a few ticks from the kept one, on the very
 * tick that the engine shows, is the kept one: a list says no more than that.
 */
function isSameList(
  asked: readonly { readonly tick: number }[],
  askedPpqn: number | undefined,
  had: readonly { readonly tick: number }[],
  hadPpqn: number | undefined,
  keptPpqn: number | null
): boolean {
  if (askedPpqn === hadPpqn) return isSame(asked, had);
  if (askedPpqn === undefined || hadPpqn === undefined || keptPpqn === hadPpqn) return false;
  return isSame(countedBy(asked, hadPpqn), countedBy(had, askedPpqn));
}

/**
 * `kept`, which reads as `had`, with what the app asks for. A list that is what it
 * was keeps the ticks it was given in. Time signatures that the
 * engine's ppqn left out read as an empty list: `areMetersPassedOn` says that the
 * app gave that very list back, and did not ask for none. No ppqn changes that.
 */
export function keptWith(
  kept: KeptTime,
  had: MusicalTime,
  asked: MusicalTime,
  areMetersPassedOn: boolean
): KeptTime {
  const ppqn = asked.ppqn ?? null;
  const isSamePpqn = asked.ppqn === had.ppqn;
  const areMetersKept = areMetersPassedOn
    ? isSamePpqn || had.meters.length === 0
    : isSameList(asked.meters, asked.ppqn, had.meters, had.ppqn, kept.meters.ppqn) &&
      had.meters.length === kept.meters.list.length;
  return {
    tempos: isSameList(asked.tempos, asked.ppqn, had.tempos, had.ppqn, kept.tempos.ppqn)
      ? kept.tempos
      : { ppqn, list: asked.tempos },
    meters: areMetersKept ? kept.meters : { ppqn, list: asked.meters },
  };
}

/** How `time` converts for clips whose ticks are counted in `ppqn`. */
export const conversionsOf = (time: MusicalTime, ppqn: number | null): SnapTempo =>
  tempoOf(time, ppqn ?? time.ppqn ?? DEFAULT_PPQN);

const songTempos = new WeakMap<MusicalTime, SnapTempo>();

/**
 * The tempo an arrangement's edits are judged with, from what it shows: its
 * `musicalTime` is counted in the ticks its clips are. Made once for each
 * object, since a drag asks at every move.
 */
export function songTempoOf({ musicalTime }: { readonly musicalTime: MusicalTime }): SnapTempo {
  const known = songTempos.get(musicalTime);
  if (known) return known;
  const tempo = conversionsOf(musicalTime, null);
  songTempos.set(musicalTime, tempo);
  return tempo;
}

/** In quarter notes, which mean the same at every ppqn. */
type Beat = number;

/** A tempo that places were put at. */
export interface PlacedTempo {
  readonly time: MusicalTime;
  /** What its ticks are counted in. */
  readonly ppqn: number | null;
  /** The beats of the places `tempoMove` has put here, by their seconds. */
  readonly beats: Map<number, Beat>;
}

export const placedTempo = (time: MusicalTime, ppqn: number | null): PlacedTempo => ({
  time,
  ppqn,
  beats: new Map(),
});

/**
 * How a place in seconds that stays on its beat goes from one tempo to another;
 * `null` when none does. On the grid of the clip times, as the clips and the loop:
 * a place there does not leave them, and one that has not moved is the same number.
 * Its beat is kept beside it, or each change would round it again: many of them
 * would take the cursor off its beat.
 */
export function tempoMove(from: PlacedTempo, to: PlacedTempo): MoveWithTempo | null {
  if (from.ppqn === to.ppqn && isSameTempo(from.time, to.time)) return null;
  const { secondsToTicks } = conversionsOf(from.time, from.ppqn);
  const { ticksToSeconds } = conversionsOf(to.time, to.ppqn);
  return (seconds) => {
    // The end of a play can be `Infinity`.
    if (!Number.isFinite(seconds)) return seconds;
    const beat = from.beats.get(seconds) ?? secondsToTicks(seconds) / (from.ppqn ?? DEFAULT_PPQN);
    const units = clipTimeUnits(ticksToSeconds(beat * (to.ppqn ?? DEFAULT_PPQN)));
    const moved = units === clipTimeUnits(seconds) ? seconds : clipTimeSeconds(units);
    to.beats.set(moved, beat);
    return moved;
  };
}

/** The tempos with `bpm` at `tick`, as a list. Throws for a tick that is not a whole number. */
export function temposWith(
  { tempos }: MusicalTime,
  ppqn: number,
  bpm: number,
  tick?: number
): MusicalTime['tempos'] {
  const map = tempos.length > 0 ? TempoMap.fromTempos(ppqn, tempos) : new TempoMap(ppqn);
  return map.withTempo(bpm, tick).entries.map((entry) => ({
    tick: entry.tick,
    bpm: entry.bpm,
    interpolation: entry.interpolation,
  }));
}

/** Whether every tempo is where it was: an empty list is 120 bpm. */
export const isSameTempo = (a: MusicalTime, b: MusicalTime): boolean =>
  isSame(playedTempos(a), playedTempos(b));

/** Whether nothing is heard, drawn or counted elsewhere: an empty list is 120 bpm or 4/4. */
export const playsSame = (a: MusicalTime, b: MusicalTime): boolean =>
  isSameTempo(a, b) && isSame(playedMeters(a), playedMeters(b));

/** Whether the two are the same at every ppqn; each is counted in one it names (`countedIn`). */
export function isSameEverywhere(a: KeptTime, b: KeptTime): boolean {
  // Whole numbers, exactly: each list times the ppqn of the other.
  const against = ({ tempos, meters }: KeptTime, other: KeptTime): MusicalTime => ({
    tempos: countedBy(tempos.list, other.tempos.ppqn ?? 1),
    meters: countedBy(meters.list, other.meters.ppqn ?? 1),
  });
  return playsSame(against(a, b), against(b, a));
}

/** A tick says its ppqn: the same beat read in other ticks is a change to announce. */
const placeOf = (tick: number, ppqn: number | undefined) => (tick === 0 ? 0 : [tick, ppqn]);

function playedTempos({ ppqn, tempos }: MusicalTime) {
  const list = tempos.length > 0 ? tempos : [{ tick: 0, bpm: DEFAULT_BPM }];
  return list.map(({ tick, bpm, interpolation }) => [
    placeOf(tick, ppqn),
    bpm,
    (tick > 0 && interpolation) || 'step',
  ]);
}

const playedMeters = ({ ppqn, meters }: MusicalTime) =>
  meters.length > 0
    ? meters.map(({ tick, numerator, denominator }) => [
        placeOf(tick, ppqn),
        numerator,
        denominator,
      ])
    : [[0, 4, 4]];
