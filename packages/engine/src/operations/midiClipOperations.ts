/**
 * The rules of placing, moving, trimming and splitting a MIDI clip, judged on
 * the beat grid (core's `beatUnits`). A MIDI clip keeps its length in beats
 * wherever it goes, so its length in seconds depends on where it is: in
 * seconds, a clip that fits before its neighbour here can run into it there.
 * Time only rises with the beats, so what fits in beats fits in seconds.
 *
 * What a caller gives and gets is seconds, as for an audio clip.
 */

import {
  BEAT_LIMIT,
  CLIP_TIME_LIMIT_UNITS,
  beatOfUnits,
  beatUnits,
  clipEndUnits,
  clipTimeSeconds,
  clipTimeUnits,
  secondsAtBeat,
} from '@waveform-playlist/core';
import type { MidiClip, SongTempo } from '@waveform-playlist/core';
import type { ClipSpan, ClipTimes } from './clipOperations';

/** Where the notes of a clip begin, its start and its end, in units of the beat grid. */
export interface MidiSpan {
  /** Below 0 for a clip whose left part is cut off, at the start of the song. */
  readonly notes: number;
  readonly start: number;
  readonly end: number;
}

/** The nearest unit of the beat grid to a time in seconds. */
export const beatUnitsAt = (tempo: SongTempo, seconds: number): number =>
  beatUnits(tempo.secondsToBeat(seconds));

const startOf = (clip: Pick<ClipSpan, 'start' | 'startBeat'>, tempo: SongTempo): number =>
  clip.startBeat != null ? beatUnits(clip.startBeat) : beatUnitsAt(tempo, clip.start);

const endOf = (clip: ClipSpan, tempo: SongTempo): number =>
  clip.durationBeats != null
    ? startOf(clip, tempo) + beatUnits(clip.durationBeats)
    : beatUnitsAt(tempo, clipTimeSeconds(clipEndUnits(clip)));

/** The span of a clip; one that is in no arrangement can be read by its seconds. */
function spanOf(clip: MidiClip, tempo: SongTempo): MidiSpan {
  const start = startOf(clip, tempo);
  const { offsetBeats } = clip;
  const notes =
    offsetBeats != null
      ? start - beatUnits(offsetBeats)
      : beatUnitsAt(tempo, clip.start - clip.offset);
  return { notes, start, end: endOf(clip, tempo) };
}

/** The time of a unit of the beat grid, in units of the clip-time grid. */
export const timeUnitsAt = (tempo: SongTempo, units: number): number =>
  clipTimeUnits(secondsAtBeat(tempo, beatOfUnits(units)));

/** The unit an edge on `units` goes to with `delta` seconds. */
const unitsAfter = (units: number, delta: number, tempo: SongTempo): number =>
  beatUnitsAt(tempo, secondsAtBeat(tempo, beatOfUnits(units)) + delta);

/** The seconds between two places, on the clip-time grid. */
const secondsBetween = (tempo: SongTempo, from: number, to: number): number =>
  from === to ? 0 : clipTimeSeconds(timeUnitsAt(tempo, to) - timeUnitsAt(tempo, from));

/** All the times of a clip on `span`. Each second is worked out from the place it is at. */
export function timesOfSpan({ notes, start, end }: MidiSpan, tempo: SongTempo) {
  return {
    start: secondsAtBeat(tempo, beatOfUnits(start)),
    duration: secondsBetween(tempo, start, end),
    offset: secondsBetween(tempo, notes, start),
    startBeat: beatOfUnits(start),
    durationBeats: beatOfUnits(end - start),
    offsetBeats: beatOfUnits(start - notes),
  } satisfies ClipTimes;
}

const furthestEnd = (clips: readonly ClipSpan[], tempo: SongTempo): number =>
  clips.reduce((end, clip) => Math.max(end, endOf(clip, tempo)), Number.NEGATIVE_INFINITY);

/** The last place a clip can end at, below the limits of clip times and of beats. */
const lastUnit = (tempo: SongTempo): number =>
  Math.min(
    beatUnitsAt(tempo, clipTimeSeconds(CLIP_TIME_LIMIT_UNITS - 1)) - 1,
    beatUnits(BEAT_LIMIT) - 1
  );

/**
 * `to` within what a clip's neighbours leave, for an edge on `from`. As for
 * audio, a bound stops an edge that goes towards it and never moves one away
 * from where it is.
 */
const within = (to: number, from: number, lowest: number, highest: number): number =>
  Math.min(Math.max(to, Math.min(lowest, from)), Math.max(highest, from));

/** `constrainClipDrag` of a MIDI clip. */
export function constrainMidiDrag(
  clip: MidiClip,
  delta: number,
  sortedClips: readonly ClipSpan[],
  clipIndex: number,
  tempo: SongTempo
): number {
  const { start, end } = spanOf(clip, tempo);
  const next = sortedClips[clipIndex + 1];
  const room = Math.min(lastUnit(tempo), next ? startOf(next, tempo) : Infinity) - end;
  const lowest = Math.max(0, furthestEnd(sortedClips.slice(0, clipIndex), tempo));
  const to = within(unitsAfter(start, delta, tempo), start, lowest, start + room);
  return secondsBetween(tempo, start, to);
}

/** `constrainBoundaryTrim` of a MIDI clip: its notes are no source that ends, so its right edge is free up to the next clip. */
export function constrainMidiTrim(
  clip: MidiClip,
  delta: number,
  boundary: 'left' | 'right',
  sortedClips: readonly ClipSpan[],
  clipIndex: number,
  minDuration: number,
  tempo: SongTempo
): number {
  const { notes, start, end } = spanOf(clip, tempo);
  const minimum = clipTimeUnits(minDuration);
  if (boundary === 'left') {
    const earlier = furthestEnd(sortedClips.slice(0, clipIndex), tempo);
    let highest = unitsAfter(end, -minDuration, tempo);
    if (timeUnitsAt(tempo, end) - timeUnitsAt(tempo, highest) < minimum) highest--;
    const asked = unitsAfter(start, delta, tempo);
    const to = within(asked, start, Math.max(0, notes, earlier), highest);
    return secondsBetween(tempo, start, to);
  }
  let lowest = unitsAfter(start, minDuration, tempo);
  if (timeUnitsAt(tempo, lowest) - timeUnitsAt(tempo, start) < minimum) lowest++;
  const next = sortedClips[clipIndex + 1];
  const room = Math.min(lastUnit(tempo), next ? startOf(next, tempo) : Infinity);
  const to = within(unitsAfter(end, delta, tempo), end, lowest, room);
  return secondsBetween(tempo, end, to);
}

/** `timesAfterMove` of a MIDI clip. */
export function midiTimesAfterMove(clip: MidiClip, delta: number, tempo: SongTempo): ClipTimes {
  const { notes, start, end } = spanOf(clip, tempo);
  const by = unitsAfter(start, delta, tempo) - start;
  return timesOfSpan({ notes: notes + by, start: start + by, end: end + by }, tempo);
}

/** `timesAfterTrim` of a MIDI clip. */
export function midiTimesAfterTrim(
  clip: MidiClip,
  boundary: 'left' | 'right',
  delta: number,
  tempo: SongTempo
): ClipTimes {
  const span = spanOf(clip, tempo);
  const edge = boundary === 'left' ? 'start' : 'end';
  return timesOfSpan({ ...span, [edge]: unitsAfter(span[edge], delta, tempo) }, tempo);
}

/** `canSplitAt` of a MIDI clip: on the unit of the beat grid nearest to `at`. */
export function canSplitMidiAt(
  clip: MidiClip,
  at: number,
  minDuration: number,
  tempo: SongTempo
): boolean {
  const { start, end } = spanOf(clip, tempo);
  const cut = beatUnitsAt(tempo, at);
  if (!(cut > start && cut < end)) return false;
  const minimum = clipTimeUnits(minDuration);
  const split = timeUnitsAt(tempo, cut);
  return split - timeUnitsAt(tempo, start) >= minimum && timeUnitsAt(tempo, end) - split >= minimum;
}

/** The times of the two halves of a MIDI clip: they touch on one beat, and their notes begin on one. */
export function midiHalves(
  clip: MidiClip,
  at: number,
  tempo: SongTempo
): { left: ClipTimes; right: ClipTimes } {
  const span = spanOf(clip, tempo);
  const cut = beatUnitsAt(tempo, at);
  return {
    left: timesOfSpan({ ...span, end: cut }, tempo),
    right: timesOfSpan({ ...span, start: cut }, tempo),
  };
}
