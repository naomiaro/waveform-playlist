/**
 * The rules of moving, trimming and splitting a MIDI clip, judged in ticks. A
 * MIDI clip keeps its length in ticks wherever it goes, so its length in
 * seconds depends on where it is: in seconds, a clip that fits before its
 * neighbour here can run into it there. Time only rises with the ticks, so what
 * fits in ticks fits in seconds.
 *
 * What a caller gives and gets is seconds, as for an audio clip. A clip whose
 * ticks nobody has counted yet (before the first engine) is judged by the
 * ticks its seconds are on, unrounded.
 */

import {
  CLIP_TIME_LIMIT_UNITS,
  clipEndUnits,
  clipTimeSeconds,
  clipTimeUnits,
  secondsAtTick,
} from '@waveform-playlist/core';
import type { MidiClip, SnapTempo } from '@waveform-playlist/core';
import type { ClipSpan, ClipTimes } from './clipOperations';

/**
 * Two routes to one place can differ in the last digits of the double: half a
 * tick is rounded up on both, and a whole one is not cut down to the one before.
 */
const TICK_TOLERANCE = 1e-6;

/** The nearest tick. */
export const wholeTick = (tick: number): number => Math.floor(tick + 0.5 + TICK_TOLERANCE);

/** A clip in ticks: where its notes begin, its start and its end. */
interface TickSpan {
  readonly notes: number;
  readonly start: number;
  readonly end: number;
  /** An edit lands on whole ticks. */
  readonly isCounted: boolean;
}

const startTickOf = (clip: Pick<ClipSpan, 'start' | 'startTick'>, tempo: SnapTempo): number =>
  clip.startTick ?? tempo.secondsToTicks(clip.start);

const endTickOf = (clip: ClipSpan, tempo: SnapTempo): number =>
  clip.durationTicks != null
    ? startTickOf(clip, tempo) + clip.durationTicks
    : tempo.secondsToTicks(clipTimeSeconds(clipEndUnits(clip)));

function tickSpanOf(clip: MidiClip, tempo: SnapTempo): TickSpan {
  const start = startTickOf(clip, tempo);
  const { offsetTicks } = clip;
  return {
    notes:
      offsetTicks != null ? start - offsetTicks : tempo.secondsToTicks(clip.start - clip.offset),
    start,
    end: endTickOf(clip, tempo),
    isCounted: clip.startTick != null && clip.durationTicks != null && offsetTicks != null,
  };
}

/** The tick an edge on `tick` goes to with `delta` seconds. */
function tickAfter(tick: number, delta: number, isCounted: boolean, tempo: SnapTempo): number {
  if (clipTimeUnits(delta) === 0) return tick;
  const to = tempo.secondsToTicks(secondsAtTick(tempo, tick) + delta);
  return isCounted ? wholeTick(to) : to;
}

const unitsAt = (tempo: SnapTempo, tick: number): number =>
  clipTimeUnits(secondsAtTick(tempo, tick));

/** The seconds between two ticks, on the grid. */
const secondsBetween = (tempo: SnapTempo, from: number, to: number): number =>
  from === to ? 0 : clipTimeSeconds(unitsAt(tempo, to) - unitsAt(tempo, from));

function timesOf({ notes, start, end, isCounted }: TickSpan, tempo: SnapTempo): ClipTimes {
  return {
    start: secondsAtTick(tempo, start),
    duration: secondsBetween(tempo, start, end),
    offset: secondsBetween(tempo, notes, start),
    startTick: isCounted ? start : undefined,
    durationTicks: isCounted ? end - start : undefined,
    offsetTicks: isCounted ? start - notes : undefined,
  };
}

const furthestEnd = (clips: readonly ClipSpan[], tempo: SnapTempo): number =>
  clips.reduce((end, clip) => Math.max(end, endTickOf(clip, tempo)), Number.NEGATIVE_INFINITY);

/** The last tick a clip can end on, below the limit of clip times. */
const lastTick = (tempo: SnapTempo): number =>
  Math.floor(tempo.secondsToTicks(clipTimeSeconds(CLIP_TIME_LIMIT_UNITS - 1)));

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
  tempo: SnapTempo
): number {
  const { start, end, isCounted } = tickSpanOf(clip, tempo);
  const next = sortedClips[clipIndex + 1];
  const room = Math.min(lastTick(tempo), next ? startTickOf(next, tempo) : Infinity) - end;
  const lowest = Math.max(0, furthestEnd(sortedClips.slice(0, clipIndex), tempo));
  const to = within(tickAfter(start, delta, isCounted, tempo), start, lowest, start + room);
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
  tempo: SnapTempo
): number {
  const { notes, start, end, isCounted } = tickSpanOf(clip, tempo);
  const earlier = furthestEnd(sortedClips.slice(0, clipIndex), tempo);
  if (boundary === 'left') {
    const latest = tempo.secondsToTicks(secondsAtTick(tempo, end) - minDuration);
    const highest = isCounted ? Math.floor(latest + TICK_TOLERANCE) : latest;
    const asked = tickAfter(start, delta, isCounted, tempo);
    const to = within(asked, start, Math.max(0, notes, earlier), highest);
    return secondsBetween(tempo, start, to);
  }
  const first = tempo.secondsToTicks(secondsAtTick(tempo, start) + minDuration);
  const lowest = isCounted ? Math.ceil(first - TICK_TOLERANCE) : first;
  const next = sortedClips[clipIndex + 1];
  const room = Math.min(lastTick(tempo), next ? startTickOf(next, tempo) : Infinity);
  // An earlier clip that reaches past this end is over what the edge would uncover.
  const highest = earlier > end ? end : room;
  const to = within(tickAfter(end, delta, isCounted, tempo), end, lowest, highest);
  return secondsBetween(tempo, end, to);
}

/** `timesAfterMove` of a MIDI clip. */
export function midiTimesAfterMove(clip: MidiClip, delta: number, tempo: SnapTempo): ClipTimes {
  const span = tickSpanOf(clip, tempo);
  const by = tickAfter(span.start, delta, span.isCounted, tempo) - span.start;
  const { notes, start, end } = span;
  return timesOf({ ...span, notes: notes + by, start: start + by, end: end + by }, tempo);
}

/** `timesAfterTrim` of a MIDI clip. */
export function midiTimesAfterTrim(
  clip: MidiClip,
  boundary: 'left' | 'right',
  delta: number,
  tempo: SnapTempo
): ClipTimes {
  const span = tickSpanOf(clip, tempo);
  const edge = boundary === 'left' ? 'start' : 'end';
  return timesOf({ ...span, [edge]: tickAfter(span[edge], delta, span.isCounted, tempo) }, tempo);
}

/** The tick a split at `at` seconds is on. */
function splitTick(span: TickSpan, at: number, tempo: SnapTempo): number {
  const tick = tempo.secondsToTicks(at);
  return span.isCounted ? wholeTick(tick) : tick;
}

/** `canSplitAt` of a MIDI clip: on the tick nearest to `at`. */
export function canSplitMidiAt(
  clip: MidiClip,
  at: number,
  minDuration: number,
  tempo: SnapTempo
): boolean {
  const span = tickSpanOf(clip, tempo);
  const tick = splitTick(span, at, tempo);
  if (!(tick > span.start && tick < span.end)) return false;
  const minimum = clipTimeUnits(minDuration);
  const split = unitsAt(tempo, tick);
  return (
    split - unitsAt(tempo, span.start) >= minimum && unitsAt(tempo, span.end) - split >= minimum
  );
}

/** The times of the two halves of a MIDI clip: they touch on one tick, and their notes begin on one. */
export function midiHalves(
  clip: MidiClip,
  at: number,
  tempo: SnapTempo
): { left: ClipTimes; right: ClipTimes } {
  const span = tickSpanOf(clip, tempo);
  const tick = splitTick(span, at, tempo);
  return {
    left: timesOf({ ...span, end: tick }, tempo),
    right: timesOf({ ...span, start: tick }, tempo),
  };
}
