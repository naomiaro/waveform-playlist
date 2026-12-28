/**
 * Where a MIDI clip is: the one record its ticks and its seconds are worked out from.
 *
 * A MIDI clip follows the tempo in all its times, so none of them can be the
 * stored one. The record holds three places (where its notes begin, its start,
 * its end) in quarter notes, which mean the same at every tempo and every ppqn,
 * and which are not rounded: an engine that counts in few ticks shows rounded
 * ticks and leaves the record as it is.
 *
 * Places and not lengths: two halves of a split share the place where their
 * notes begin, and clips that touch share an edge, so each pair is rounded to
 * one tick at any ppqn. A length rounded by itself would part them.
 */

import {
  clipEndUnits,
  clipTimeSeconds,
  clipTimeUnits,
  midiNotesEndBeat,
  secondsAtTick,
} from '@waveform-playlist/core';
import type { MidiClip, NewMidiClip, SnapTempo } from '@waveform-playlist/core';
import { wholeTick } from '../operations/midiClipOperations';

/**
 * A place in the song. `ticks` is a count that was given before the first
 * engine, which says what a tick is; it is 0 from then on.
 */
export interface Place {
  /** In quarter notes. */
  readonly beat: number;
  readonly ticks: number;
}

/** The times of a clip, as an app gives them: each in seconds, in ticks or not at all. */
export type GivenTimes = Pick<
  NewMidiClip,
  'start' | 'startTick' | 'duration' | 'durationTicks' | 'offset' | 'offsetTicks'
>;

export interface MidiPlaces {
  /** Where beat 0 of the notes is. Below 0 for a clip whose left part is cut off, at the start of the song. */
  readonly notes: Place;
  readonly start: Place;
  readonly end: Place;
  /** The end is worked out from the notes: nobody gave the clip a length. Until an engine says what a tick is. */
  readonly isOpen?: boolean;
  /**
   * What the app gave before the first engine, while no tempo has moved the
   * clip: a song whose tempos are in ticks of no known ppqn has other seconds
   * once the engine says it, and then the clip is where it was asked for.
   */
  readonly given?: GivenTimes;
}

/** The tempo to convert with. `isCounted`: an engine has said what a tick is. */
export interface CountingTempo {
  readonly tempo: SnapTempo;
  readonly isCounted: boolean;
}

const plus = (place: Place, { beat, ticks }: Place, sign: 1 | -1 = 1): Place => ({
  beat: place.beat + sign * beat,
  ticks: place.ticks + sign * ticks,
});

const isSamePlace = (a: Place, b: Place): boolean => a.beat === b.beat && a.ticks === b.ticks;

/** The tick of a place: a whole one, once an engine counts them. */
function tickOf({ beat, ticks }: Place, { tempo, isCounted }: CountingTempo): number {
  const tick = beat * tempo.ppqn + ticks;
  return isCounted ? wholeTick(tick) : tick;
}

const secondsOf = (place: Place, at: CountingTempo): number =>
  secondsAtTick(at.tempo, tickOf(place, at));

const placeOfTicks = (ticks: number, { tempo, isCounted }: CountingTempo): Place =>
  isCounted ? { beat: ticks / tempo.ppqn, ticks: 0 } : { beat: 0, ticks };

/** On the nearest tick, or where it is while nothing counts them. Clips that touch in seconds touch here. */
function placeOfSeconds(seconds: number, { tempo, isCounted }: CountingTempo): Place {
  const tick = tempo.secondsToTicks(clipTimeSeconds(clipTimeUnits(seconds)));
  return { beat: (isCounted ? wholeTick(tick) : tick) / tempo.ppqn, ticks: 0 };
}

/**
 * The place of a time in seconds as far from `from` as it is from the seconds
 * that one is at. Before the first engine a place given in ticks is where no
 * ppqn says yet, and all the places of its clip share what is not known.
 */
function placeNear(seconds: number, from: Place, at: CountingTempo): Place {
  const place = placeOfSeconds(seconds, at);
  if (from.ticks === 0) return place;
  const known = placeOfSeconds(secondsOf(from, at), at);
  return { beat: from.beat + place.beat - known.beat, ticks: from.ticks };
}

/** Where a clip without a length ends: at its last note, a quarter note from its start at least. */
function openEnd(clip: NewMidiClip, notes: Place, start: Place, at: CountingTempo): Place {
  const lastNote = plus(notes, { beat: midiNotesEndBeat(clip.midiNotes), ticks: 0 });
  const quarter = plus(start, { beat: 1, ticks: 0 });
  return tickOf(lastNote, at) > tickOf(quarter, at) ? lastNote : quarter;
}

/** A clip starts on one tick and ends on a later one. */
function endAfter(start: Place, end: Place, at: CountingTempo): Place {
  if (!at.isCounted || tickOf(end, at) > tickOf(start, at)) return end;
  return { beat: (tickOf(start, at) + 1) / at.tempo.ppqn, ticks: 0 };
}

/**
 * Where the notes of a clip begin: not after the clip does. On ticks of a
 * coarse ppqn the two can look the same, with the notes a part of a tick later.
 */
const notAfter = (notes: Place, start: Place): Place =>
  notes.ticks === start.ticks && notes.beat > start.beat ? start : notes;

/**
 * The places of a clip that comes in or that an edit has given other times.
 * Ticks count before seconds. `held` is the record of the clip with its id: a
 * place that is where that one shows it is that place, not the rounded one, so
 * a copy (`{ ...clip, name }`) is the clip that was there. `hasNewNotes`: it
 * brings other notes than that clip has, so a length it says is its own.
 */
export function placesOf(
  clip: NewMidiClip,
  at: CountingTempo,
  held: MidiPlaces | undefined,
  hasNewNotes = false
): MidiPlaces {
  const fromTicks = (place: Place, was: Place | undefined): Place =>
    was && tickOf(was, at) === tickOf(place, at) ? was : place;
  const fromSeconds = (seconds: number, was: Place | undefined, near = was): Place => {
    if (was && clipTimeUnits(secondsOf(was, at)) === clipTimeUnits(seconds)) return was;
    return near ? placeNear(seconds, near, at) : placeOfSeconds(seconds, at);
  };

  const { startTick, durationTicks, offsetTicks, duration } = clip;
  const asked =
    startTick != null
      ? fromTicks(placeOfTicks(startTick, at), held?.start)
      : fromSeconds(clip.start ?? 0, held?.start);
  // Counted from the tick that is shown: the lengths an app reads are from there.
  const shownStart = at.isCounted ? placeOfTicks(tickOf(asked, at), at) : asked;
  const startSeconds = startTick != null ? secondsOf(asked, at) : (clip.start ?? 0);

  const offset = clip.offset ?? 0;
  const notesPlace =
    offsetTicks != null
      ? fromTicks(plus(shownStart, placeOfTicks(offsetTicks, at), -1), held?.notes)
      : clipTimeUnits(offset) === 0
        ? asked
        : fromSeconds(startSeconds - offset, held?.notes, asked);
  // A start that comes to the tick its notes begin on is where they begin.
  const isAtNotes =
    at.isCounted && asked !== held?.start && tickOf(asked, at) === tickOf(notesPlace, at);
  const start = isAtNotes ? notesPlace : asked;
  const notes = notAfter(notesPlace, start);

  const lengthOf = (): Place => {
    if (durationTicks != null) {
      return fromTicks(plus(shownStart, placeOfTicks(durationTicks, at)), held?.end);
    }
    if (duration != null) return fromSeconds(startSeconds + duration, held?.end, asked);
    return openEnd(clip, notes, start, at);
  };
  const end = endAfter(start, lengthOf(), at);

  if (at.isCounted) return { notes, start, end };
  const isAsHeld =
    held !== undefined &&
    isSamePlace(held.notes, notes) &&
    isSamePlace(held.start, start) &&
    isSamePlace(held.end, end);
  const isOpen = durationTicks == null && duration == null;
  if (!isAsHeld) return { notes, start, end, isOpen, given: timesOf(clip) };
  return hasNewNotes ? { ...held, isOpen, given: held.given && timesOf(clip) } : held;
}

/**
 * The places with the clip in the song and a part of it left. Before the first
 * engine a place can be a count of ticks less some beats, and a finer ppqn makes
 * the count the shorter one: the clip moves to the start of the song, or is a tick long.
 */
function insideSong(places: MidiPlaces, { tempo: { ppqn } }: CountingTempo): MidiPlaces {
  const tickAt = ({ beat, ticks }: Place) => beat * ppqn + ticks;
  const before = Math.min(0, tickAt(places.start));
  const [notes, start, end] = [places.notes, places.start, places.end].map((place) =>
    before < 0 ? plus(place, { beat: -before / ppqn, ticks: 0 }) : place
  );
  const isEmpty = tickAt(end) <= tickAt(start);
  if (before === 0 && !isEmpty) return places;
  return {
    ...places,
    notes,
    start,
    end: isEmpty ? plus(start, { beat: 1 / ppqn, ticks: 0 }) : end,
  };
}

function timesOf(clip: GivenTimes): GivenTimes {
  const { start, startTick, duration, durationTicks, offset, offsetTicks } = clip;
  return { start, startTick, duration, durationTicks, offset, offsetTicks };
}

/** The first engine says what a tick is: a record without counts of no known ppqn. */
export function countedPlaces(
  clip: NewMidiClip,
  { notes, start, end, isOpen, given }: MidiPlaces,
  at: CountingTempo
): MidiPlaces {
  if (given) return placesOf({ ...clip, ...given }, at, undefined);
  const counted = ({ beat, ticks }: Place): Place =>
    ticks === 0 ? { beat, ticks } : { beat: beat + ticks / at.tempo.ppqn, ticks: 0 };
  const [from, begin] = [counted(notes), counted(start)];
  const last = isOpen ? openEnd(clip, from, begin, at) : counted(end);
  return insideSong({ notes: from, start: begin, end: last }, at);
}

/**
 * The record after a tempo change: the clip keeps its beats, and not what it was
 * given in seconds. With another ppqn before the first engine the last note of a
 * clip without a length can lie on the other side of a quarter note.
 */
export const atOtherTempo = (
  clip: NewMidiClip,
  { notes, start, end, isOpen }: MidiPlaces,
  at: CountingTempo
): MidiPlaces =>
  isOpen && !at.isCounted
    ? { notes, start, end: openEnd(clip, notes, start, at), isOpen }
    : { notes, start, end };

/**
 * The clip with the times of its record: the one place that writes a MIDI
 * clip's ticks and seconds. Always a new object, also when no time of the clip
 * changed: its notes may be at other seconds, and who draws or plays a clip
 * tells a change by the object.
 */
export function projectMidiClip(
  clip: NewMidiClip,
  record: MidiPlaces,
  at: CountingTempo
): MidiClip {
  // Only shown there before an engine: the record keeps what an undo of the ppqn needs.
  const places = insideSong(record, at);
  const [notesTick, startTick] = [tickOf(places.notes, at), tickOf(places.start, at)];
  // A window that a coarse ppqn rounds to nothing is a tick long while it counts.
  const endTick = at.isCounted
    ? Math.max(tickOf(places.end, at), startTick + 1)
    : tickOf(places.end, at);
  const unitsAt = (tick: number) => clipTimeUnits(secondsAtTick(at.tempo, tick));
  const [notes, start, end] = [notesTick, startTick, endTick].map(unitsAt);
  const lastNote = unitsAt(notesTick + midiNotesEndBeat(clip.midiNotes) * at.tempo.ppqn);
  return {
    ...clip,
    ...(at.isCounted
      ? { startTick, durationTicks: endTick - startTick, offsetTicks: startTick - notesTick }
      : givenTicks(clip, places)),
    start: clipTimeSeconds(start),
    duration: clipTimeSeconds(end - start),
    offset: clipTimeSeconds(start - notes),
    sourceDuration: clipTimeSeconds(Math.max(end, lastNote) - notes),
  };
}

/** Where a new MIDI clip will be in a song at this tempo, with all its times: what `addTrack` makes of it. */
export function midiClipAt(clip: NewMidiClip, tempo: SnapTempo): MidiClip {
  const at = { tempo, isCounted: true };
  return projectMidiClip(clip, placesOf(clip, at, undefined), at);
}

/** Before the first engine a clip has the tick fields it was given, while they still say where it is. */
function givenTicks(clip: NewMidiClip, { notes, start, end }: MidiPlaces) {
  const kept = (field: number | undefined, place: Place) =>
    field != null && place.beat === 0 && place.ticks === field ? field : undefined;
  return {
    startTick: kept(clip.startTick, start),
    durationTicks: kept(clip.durationTicks, plus(end, start, -1)),
    offsetTicks: kept(clip.offsetTicks, plus(start, notes, -1)),
  };
}

/**
 * Clips that touch share the place they touch at: on ticks of a coarse ppqn
 * two places can look the same, and the clips would overlap at a finer one.
 * `isHeld` says which records are not to change (a clip that did not change);
 * a new clip next to one takes its place. In any order. Before the first engine
 * two edges touch at the same time on the grid of clip times. One counted in
 * ticks of no known ppqn and one in seconds do so by chance, and stay apart: the
 * ppqn can move them away from each other, and a clip that had one of each as its
 * ends would lose its length.
 */
export function shareEdges<Clip extends MidiClip>(
  records: Map<Clip, MidiPlaces>,
  isHeld: (clip: Clip) => boolean,
  isCounted: boolean
): Map<Clip, MidiPlaces> {
  const [startOf, endOf] = isCounted
    ? [(c: Clip) => c.startTick ?? 0, (c: Clip) => (c.startTick ?? 0) + (c.durationTicks ?? 0)]
    : [(c: Clip) => clipTimeUnits(c.start), (c: Clip) => clipEndUnits(c)];
  const inOrder = [...records.keys()].sort((a, b) => startOf(a) - startOf(b));
  const shared = new Map(records);
  inOrder.forEach((after, i) => {
    const before = inOrder[i - 1];
    if (!before || endOf(before) !== startOf(after)) return;
    const [left, right] = [shared.get(before)!, shared.get(after)!];
    if (isSamePlace(left.end, right.start) || left.end.ticks !== right.start.ticks) return;
    if (!isHeld(before)) shared.set(before, { ...left, end: right.start, isOpen: false });
    else if (!isHeld(after)) {
      const start = left.end;
      const isAtNotes = isSamePlace(right.notes, right.start);
      const notes = isAtNotes ? start : notAfter(right.notes, start);
      shared.set(after, { ...right, notes, start });
    }
  });
  return shared;
}
