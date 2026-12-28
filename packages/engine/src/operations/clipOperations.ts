/**
 * Clip Operations
 *
 * Pure functions for constraining clip movement, boundary trimming,
 * and splitting clips on a timeline. Positions and deltas are seconds; every
 * comparison and every sum is made on the clip-time grid (`clipTimeUnits`,
 * a clip's end by `clipEndUnits`), so clips that touch stay touching through
 * any number of edits.
 */

import type {
  AudioClip,
  ClipOfKind,
  ClipId,
  LoadingClip,
  MidiClip,
  SnapTempo,
  TrackClip,
} from '@waveform-playlist/core';
import {
  CLIP_TIME_LIMIT_UNITS,
  clipDurationUnits,
  clipEndUnits,
  clipSourceDuration,
  clipTimeSeconds,
  clipTimeUnits,
  createClipFromSeconds,
  createClipId,
  isMidiClip,
  isLoadingClip,
  loadingClipSpan,
} from '@waveform-playlist/core';
import {
  canSplitMidiAt,
  constrainMidiDrag,
  constrainMidiTrim,
  midiHalves,
  midiTimesAfterMove,
  midiTimesAfterTrim,
} from './midiClipOperations';

/**
 * What a move or a trim collides with: a clip's place on the timeline, in
 * seconds, and a MIDI clip's in ticks too.
 */
export interface ClipSpan {
  readonly id: ClipId;
  readonly start: number;
  readonly duration: number;
  readonly startTick?: number;
  readonly durationTicks?: number;
}

/**
 * Where a clip is after an edit: what a preview draws and what the release
 * stores. The length of a MIDI clip in seconds depends on where it is, so it
 * can change with a move. The tick fields are a MIDI clip's.
 */
export interface ClipTimes {
  readonly start: number;
  readonly duration: number;
  readonly offset: number;
  readonly startTick?: number;
  readonly durationTicks?: number;
  readonly offsetTicks?: number;
}

const spansMemo = new WeakMap<readonly (TrackClip | LoadingClip)[], ClipSpan[]>();

/** What a loading clip of unknown length holds: its start, one unit of the grid long. */
const UNKNOWN_LENGTH_SECONDS = clipTimeSeconds(1);

/**
 * A track's clips as a move or a trim sees them, in timeline order (#859).
 * A loaded clip is itself (so `indexOf(clip)` finds it). A loading clip is
 * its `loadingClipSpan`; when only its start is known it holds that start
 * (one unit of the clip-time grid), so no edit covers the start, and the
 * arrangement cuts the clip where the next one starts when its audio arrives
 * (also one whose duration, offset or peaks leave no usable length). A
 * loading clip whose start is not usable is left out. The result is the same
 * array for the same clips array; do not mutate it.
 */
export function trackClipSpans(clips: readonly (TrackClip | LoadingClip)[]): ClipSpan[] {
  const memo = spansMemo.get(clips);
  if (memo) return memo;
  const spans: ClipSpan[] = [];
  for (const clip of clips) {
    if (!isLoadingClip(clip)) {
      spans.push(clip);
      continue;
    }
    const span = loadingClipSpan(clip);
    if (!span) continue;
    const duration =
      span.end === null
        ? UNKNOWN_LENGTH_SECONDS
        : clipTimeSeconds(clipTimeUnits(span.end) - clipTimeUnits(span.start));
    spans.push({ id: clip.id, start: clipTimeSeconds(clipTimeUnits(span.start)), duration });
  }
  spans.sort((a, b) => clipTimeUnits(a.start) - clipTimeUnits(b.start));
  spansMemo.set(clips, spans);
  return spans;
}

/**
 * `delta` within [lower, upper] (all in grid units), each bound widened to
 * include 0 (#859): a bound only stops a change TOWARDS it and never forces
 * one away from where the clip is. On valid clips the bounds already hold 0
 * and this is the plain clamp; on clips that overlap, start before 0 or are
 * shorter than the minimum, a delta of 0 changes nothing and an edit can
 * reduce what is wrong but not add to it. The answer is in seconds.
 */
function clampKeepingZero(delta: number, lower: number, upper: number): number {
  const clamped = Math.min(Math.max(delta, Math.min(lower, 0)), Math.max(upper, 0));
  // -0 (a bound of -offset with offset 0) reads as 0.
  return clamped === 0 ? 0 : clipTimeSeconds(clamped);
}

/**
 * Where the clips before `clipIndex` end, in grid units: the furthest end, not
 * the end of the one next to it, since a long clip can reach past a shorter one
 * that starts later (clips a tempo change made overlap, #1343).
 */
function endOfEarlierClips(sortedClips: readonly ClipSpan[], clipIndex: number): number {
  return sortedClips
    .slice(0, clipIndex)
    .reduce((end, span) => Math.max(end, clipEndUnits(span)), Number.NEGATIVE_INFINITY);
}

/**
 * Constrain clip movement delta to prevent overlaps with adjacent clips,
 * going before 0 and ending at or past `CLIP_TIME_LIMIT_SECONDS`. A clip that
 * already overlaps a neighbour or starts before 0 can move away from it, not
 * further in.
 *
 * @param clip - The clip being dragged
 * @param delta - Requested movement in seconds (negative = left, positive = right)
 * @param sortedClips - Everything on the track it collides with, sorted by start
 *   (`trackClipSpans`: loaded clips and the spans of loading ones)
 * @param clipIndex - Index of the dragged clip in sortedClips
 * @param tempo - The song's (core's `tempoOf(arrangement.musicalTime, ppqn)`): a MIDI clip is judged in
 *   ticks and lands on one, since its length in seconds depends on where it is
 * @returns Constrained delta in seconds that prevents overlaps
 */
export function constrainClipDrag(
  clip: TrackClip,
  delta: number,
  sortedClips: readonly ClipSpan[],
  clipIndex: number,
  tempo: SnapTempo
): number {
  if (isMidiClip(clip)) return constrainMidiDrag(clip, delta, sortedClips, clipIndex, tempo);
  const start = clipTimeUnits(clip.start);
  // Cannot go before 0, nor end at or past the limit of clip times
  let lower = -start;
  let upper = CLIP_TIME_LIMIT_UNITS - 1 - clipEndUnits(clip);

  // Cannot overlap an earlier clip: start + delta >= its end
  lower = Math.max(lower, endOfEarlierClips(sortedClips, clipIndex) - start);

  // Cannot overlap next clip: end + delta <= its start
  if (clipIndex < sortedClips.length - 1) {
    const nextClip = sortedClips[clipIndex + 1];
    upper = Math.min(upper, clipTimeUnits(nextClip.start) - clipEndUnits(clip));
  }

  return clampKeepingZero(clipTimeUnits(delta), lower, upper);
}

/**
 * Constrain boundary trim delta for left or right edge of a clip.
 *
 * LEFT boundary: delta moves the left edge (positive = shrink, negative = expand)
 * - start += delta, offset += delta, duration -= delta
 *
 * RIGHT boundary: delta applied to duration (positive = expand, negative = shrink)
 * - duration += delta
 * - an audio clip ends with its source at the latest; a MIDI clip can go on
 *   past its last note
 *
 * A bound the clip already breaks (an edge inside a neighbour, a clip shorter
 * than the minimum) stops the edge where it is: a delta of 0 changes nothing.
 *
 * @param clip - The clip being trimmed
 * @param delta - Requested trim delta in seconds
 * @param boundary - Which edge is being trimmed: 'left' or 'right'
 * @param sortedClips - Everything on the track it collides with, sorted by start
 *   (`trackClipSpans`)
 * @param clipIndex - Index of the trimmed clip in sortedClips
 * @param minDuration - Minimum allowed clip duration in seconds
 * @param tempo - The song's (core's `tempoOf(arrangement.musicalTime, ppqn)`): a MIDI clip is judged in ticks
 * @returns Constrained delta in seconds
 */
export function constrainBoundaryTrim(
  clip: TrackClip,
  delta: number,
  boundary: 'left' | 'right',
  sortedClips: readonly ClipSpan[],
  clipIndex: number,
  minDuration: number,
  tempo: SnapTempo
): number {
  if (isMidiClip(clip)) {
    return constrainMidiTrim(clip, delta, boundary, sortedClips, clipIndex, minDuration, tempo);
  }
  const start = clipTimeUnits(clip.start);
  const offset = clipTimeUnits(clip.offset);
  const duration = clipDurationUnits(clip);
  const minimum = clipTimeUnits(minDuration);

  if (boundary === 'left') {
    // start + delta >= 0, and offset + delta >= 0
    // Cannot overlap an earlier clip: start + delta >= its end
    const lower = Math.max(-start, -offset, endOfEarlierClips(sortedClips, clipIndex) - start);
    // duration - delta >= minimum (the end in the source does not move, so the
    // offset stays below it and below the limit of clip times)
    const upper = duration - minimum;
    return clampKeepingZero(clipTimeUnits(delta), lower, upper);
  }

  // RIGHT boundary: duration + delta >= minimum
  const lower = minimum - duration;
  // offset + (duration + delta) <= sourceDuration, and both ends, on the timeline
  // and in the source, stay below the limit of clip times
  let upper = Math.min(
    clipTimeUnits(clip.sourceDuration) - offset - duration,
    CLIP_TIME_LIMIT_UNITS - 1 - (start + duration),
    CLIP_TIME_LIMIT_UNITS - 1 - (offset + duration)
  );
  // start + (duration + delta) <= the next clip's start
  if (clipIndex < sortedClips.length - 1) {
    const nextClip = sortedClips[clipIndex + 1];
    upper = Math.min(upper, clipTimeUnits(nextClip.start) - start - duration);
  }
  // An earlier clip that reaches past this end is over what the edge would uncover
  if (endOfEarlierClips(sortedClips, clipIndex) > start + duration) upper = Math.min(upper, 0);
  return clampKeepingZero(clipTimeUnits(delta), lower, upper);
}

/** Where `clip` is once it has moved by `delta` seconds, a delta `constrainClipDrag` allows. */
export function timesAfterMove(clip: TrackClip, delta: number, tempo: SnapTempo): ClipTimes {
  if (isMidiClip(clip)) return midiTimesAfterMove(clip, delta, tempo);
  return {
    start: clipTimeSeconds(clipTimeUnits(clip.start) + clipTimeUnits(delta)),
    // On the grid with the start, so the end moves by exactly the delta.
    duration: clipTimeSeconds(clipDurationUnits(clip)),
    offset: clip.offset,
  };
}

/** Where `clip` is once `boundary` has moved by `delta` seconds, a delta `constrainBoundaryTrim` allows. */
export function timesAfterTrim(
  clip: TrackClip,
  boundary: 'left' | 'right',
  delta: number,
  tempo: SnapTempo
): ClipTimes {
  if (isMidiClip(clip)) return midiTimesAfterTrim(clip, boundary, delta, tempo);
  const change = clipTimeUnits(delta);
  const start = clipTimeUnits(clip.start);
  const duration = clipDurationUnits(clip);
  if (boundary === 'left') {
    return {
      start: clipTimeSeconds(start + change),
      duration: clipTimeSeconds(duration - change),
      offset: clipTimeSeconds(clipTimeUnits(clip.offset) + change),
    };
  }
  return {
    start: clipTimeSeconds(start),
    duration: clipTimeSeconds(duration + change),
    offset: clip.offset,
  };
}

/**
 * Snap a split position, in samples of a view, down to a pixel boundary of
 * that view. The caller converts the result to seconds at the view's rate.
 *
 * @param splitSample - The sample position to snap
 * @param samplesPerPixel - Current zoom level (samples per pixel)
 * @returns Snapped sample position
 */
export function calculateSplitPoint(splitSample: number, samplesPerPixel: number): number {
  return Math.floor(splitSample / samplesPerPixel) * samplesPerPixel;
}

/**
 * Split a clip into two clips at the given time.
 *
 * The left clip retains the original fadeIn; the right clip retains the original fadeOut.
 * Both clips share the same waveformData reference and the same `src`.
 * A MIDI clip's halves both keep its whole `midiNotes` list (the same array),
 * `midiChannel` and `midiProgram` (#838): like an audio clip's buffer, the notes
 * are the source and each half is a window on them (`offset` and
 * `duration`), the notes the Tone MIDI tracks play and the piano roll
 * draws. A note that crosses the split is released by the left half at the
 * split (a SoundFont sample that does not loop rings on) and struck again
 * there by the right half.
 * The left clip keeps the original's `id`; the right clip gets a new one.
 * If the clip has a name, suffixes " (1)" and " (2)" are appended.
 * The halves touch on the clip-time grid, and together they are as long as
 * the clip was. A MIDI clip is split on the tick nearest to `at`.
 *
 * @param clip - The clip to split
 * @param at - The time on the timeline where the split occurs, in seconds
 * @param tempo - The song's (core's `tempoOf(arrangement.musicalTime, ppqn)`)
 * @returns Object with `left` and `right`, clips of the clip's kind
 */
export function splitClip<T extends TrackClip>(
  clip: T,
  at: number,
  tempo: SnapTempo
): { left: ClipOfKind<T>; right: ClipOfKind<T> } {
  // Each half is a clip of the kind its splitter takes.
  const halves = isMidiClip(clip)
    ? splitMidiClip(clip, at, tempo)
    : splitAudioClip(clip as AudioClip, at);
  return halves as { left: ClipOfKind<T>; right: ClipOfKind<T> };
}

const halfName = ({ name }: TrackClip, half: 1 | 2) => (name ? `${name} (${half})` : undefined);

/** Where the two halves of an audio clip split at `at` (seconds) lie, and their names. */
function halvesOf(clip: AudioClip, at: number) {
  const split = clipTimeUnits(at);
  const start = clipTimeUnits(clip.start);
  const leftDuration = split - start;
  const rightDuration = clipDurationUnits(clip) - leftDuration;

  return {
    left: {
      start: clipTimeSeconds(start),
      duration: clipTimeSeconds(leftDuration),
      offset: clip.offset,
      name: halfName(clip, 1),
    },
    right: {
      start: clipTimeSeconds(split),
      duration: clipTimeSeconds(rightDuration),
      offset: clipTimeSeconds(clipTimeUnits(clip.offset) + leftDuration),
      name: halfName(clip, 2),
    },
  };
}

// The left half keeps the clip's id (#848): whatever names the clip (an
// element, a selection) follows it; the right half is the new clip. The halves
// of an audio clip have no `startTick`: the arrangement gives each its own.

/** Not through `createMidiClip`: both halves keep the clip's own notes and its source's length. */
function splitMidiClip(
  clip: MidiClip,
  at: number,
  tempo: SnapTempo
): { left: MidiClip; right: MidiClip } {
  const { left, right } = midiHalves(clip, at, tempo);
  return {
    left: { ...clip, ...left, name: halfName(clip, 1) },
    right: { ...clip, ...right, name: halfName(clip, 2), id: createClipId() },
  };
}

function splitAudioClip(clip: AudioClip, at: number): { left: AudioClip; right: AudioClip } {
  const halves = halvesOf(clip, at);
  const shared = {
    // The source's length from its owner, as the factory and the arrangement
    // read it (#1096).
    sourceDuration: clipSourceDuration(clip),
    gain: clip.gain,
    color: clip.color,
    waveformData: clip.waveformData,
    src: clip.src,
  };
  // The halves keep the clip's buffer, set after the factory: the factory
  // has the source's length in `sourceDuration` already, read from its
  // owner (the buffer, when there is one; #1096), and the halves of a clip
  // lie inside its range in the source.
  const { audioBuffer } = clip;
  return {
    left: {
      ...createClipFromSeconds({ ...shared, ...halves.left, fadeIn: clip.fadeIn }),
      audioBuffer,
      id: clip.id,
    },
    right: {
      ...createClipFromSeconds({ ...shared, ...halves.right, fadeOut: clip.fadeOut }),
      audioBuffer,
    },
  };
}

/**
 * Check whether a clip can be split at the given time.
 *
 * The split point must be strictly inside the clip (not at start or end),
 * and both resulting clips must meet the minimum duration requirement.
 *
 * @param clip - The clip to check
 * @param at - The time on the timeline to test, in seconds
 * @param minDuration - Minimum allowed clip duration in seconds
 * @param tempo - The song's (core's `tempoOf(arrangement.musicalTime, ppqn)`): a MIDI clip is split on a tick
 * @returns true if the split is valid
 */
export function canSplitAt(
  clip: TrackClip,
  at: number,
  minDuration: number,
  tempo: SnapTempo
): boolean {
  if (isMidiClip(clip)) return canSplitMidiAt(clip, at, minDuration, tempo);
  const split = clipTimeUnits(at);
  const clipStart = clipTimeUnits(clip.start);
  const clipEnd = clipEndUnits(clip);

  // Must be strictly within clip bounds
  if (split <= clipStart || split >= clipEnd) {
    return false;
  }

  // Both resulting clips must meet minimum duration
  const minimum = clipTimeUnits(minDuration);
  return split - clipStart >= minimum && clipEnd - split >= minimum;
}
