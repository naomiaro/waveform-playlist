/**
 * Clip times are seconds, and they are compared on one grid.
 *
 * A clip holds no sample count and no sample rate: its `start` is a place on
 * the timeline and its `offset` and `duration` are places in its audio, all
 * in seconds, which mean the same on every machine. Doubles in seconds
 * cannot be compared exactly (`0.1 + 0.2 !== 0.3`), so every comparison of
 * clip times is made in whole units of this grid. A clip's end is the unit
 * of `start + duration` (`clipEndUnits`), which is the unit of the next
 * clip's start when an app computed that start as the same sum. An edit
 * computes in units and stores `clipTimeSeconds(units)`, so an edited clip's
 * times are grid values, and sums of grid values are exact.
 *
 * The grid is 282,240,000 units per second (2^10 · 3^2 · 5^4 · 7^2): every
 * common sample rate divides it, so a time that is a whole sample at such a
 * rate is a whole unit, and it comes back as the same sample. Units are
 * whole numbers in doubles. A time in seconds is a double too, and those
 * thin out. A clip's end is read back from two of them, as the unit of
 * `start + duration`: from about 7.98 million seconds on (where that times
 * the units per second passes 2^51, and doubles are half a unit apart) it
 * can come back a unit late, so clips that touch would overlap. Clip times
 * (a start, an offset, the end on the timeline and the end in the source)
 * therefore end at 2^22 s, with room to spare: `CLIP_TIME_LIMIT_SECONDS`.
 */

import { SOURCE_END_TOLERANCE_UNITS } from './sourceEndTolerance';
import { shownValue } from './shownValue';

/** Units of the clip-time grid in one second. */
export const CLIP_TIME_UNITS_PER_SECOND = 282_240_000;

/**
 * Clip times end here, in seconds: 2^22 s (4,194,304 s, about 48.5 days). A
 * clip's `start`, `offset`, end (`start + duration`) and end in the source
 * (`offset + duration`) must be less than this; a clip with one at or past
 * it is refused with a `RangeError`, and an edit stops before it. Below it a
 * clip's end reads back as the exact unit an edit stored. So no clip, and no
 * position in one, is 2^22 s or more from the start of the timeline or of its
 * source.
 */
export const CLIP_TIME_LIMIT_SECONDS = 2 ** 22;

/** `CLIP_TIME_LIMIT_SECONDS` in units of the grid: a clip time's unit must be less than this. */
export const CLIP_TIME_LIMIT_UNITS = CLIP_TIME_LIMIT_SECONDS * CLIP_TIME_UNITS_PER_SECOND;

/** Which of a clip's times is at or past `CLIP_TIME_LIMIT_SECONDS`. */
export type ClipTimeOverLimit = 'start' | 'offset' | 'end' | 'sourceEnd';

/**
 * The first of a clip's times (`start`, `offset`, its end on the timeline,
 * `start + duration`, and its end in the source, `offset + duration`
 * counted from the parts as `clipSourceEndUnits` counts it) whose grid unit
 * is at or past the limit, or null when none is. With the end in
 * the source below the limit, every split half and carved part of the clip
 * is too. A value that is not a number is not judged here (null for it).
 */
export function clipTimeOverLimit(clip: {
  start: number;
  offset: number;
  duration: number;
}): ClipTimeOverLimit | null {
  if (clipTimeUnits(clip.start) >= CLIP_TIME_LIMIT_UNITS) return 'start';
  if (clipTimeUnits(clip.offset) >= CLIP_TIME_LIMIT_UNITS) return 'offset';
  if (clipEndUnits(clip) >= CLIP_TIME_LIMIT_UNITS) return 'end';
  if (clipSourceEndUnits(clip) >= CLIP_TIME_LIMIT_UNITS) {
    return 'sourceEnd';
  }
  return null;
}

/**
 * The sentence for a clip time at or past the limit: what must hold, and the
 * value given. The check is on the grid, so a value a hair below the limit
 * that rounds to it is said to be the limit there.
 */
export function clipTimeLimitMessage(
  which: ClipTimeOverLimit,
  clip: { start: number; offset: number; duration: number }
): string {
  const value =
    which === 'end'
      ? clip.start + clip.duration
      : which === 'sourceEnd'
        ? clip.offset + clip.duration
        : clip[which];
  const name =
    which === 'end'
      ? 'the end (start + duration)'
      : which === 'sourceEnd'
        ? 'the end in the source (offset + duration)'
        : which;
  const onTheGrid =
    value < CLIP_TIME_LIMIT_SECONDS
      ? `, which is ${CLIP_TIME_LIMIT_SECONDS} on the clip-time grid`
      : '';
  return (
    `${name} must be less than ${CLIP_TIME_LIMIT_SECONDS} seconds (2^22, about 48 days), ` +
    `got ${shownValue(value)}${onTheGrid}`
  );
}

/**
 * Whether a clip's end in its source runs past the end of the source by more
 * than one sample at 44100 Hz (#1093). The end in the source is
 * `clipSourceEndUnits`, as `clipTimeOverLimit` and `clipSourceSamples` read
 * it: the offset's unit plus the clip's length on the grid
 * (`clipDurationUnits`, from its start to its end), the length every edit (a
 * trim, a split, a carve) computes with, so an edit of a clip that passes
 * gives parts that pass. Rounding stays inside the margin: a duration
 * computed in seconds as the source's length less the offset. A source
 * length that is not a number is not judged here: a comparison with NaN is
 * false.
 */
export function clipRunsPastSource(
  clip: { start: number; offset: number; duration: number },
  sourceDuration: number
): boolean {
  return clipSourceEndUnits(clip) > clipTimeUnits(sourceDuration) + SOURCE_END_TOLERANCE_UNITS;
}

/**
 * The length of a clip's source, in seconds, from its one owner (#1096): the
 * buffer's duration when the clip has a buffer, else its declared
 * `sourceDuration`, else its waveform data's duration; `undefined` when it
 * has none of them. `null` is not given. The value is returned as it is: a
 * caller that needs a usable number checks it. A MIDI clip takes no buffer
 * (its notes are its source), so for one this is its declared length, else
 * its peaks'.
 */
export function clipSourceDuration(clip: {
  audioBuffer?: { duration: number } | null;
  sourceDuration?: number | null;
  waveformData?: { duration: number } | null;
}): number | undefined {
  if (clip.audioBuffer != null) return clip.audioBuffer.duration;
  if (clip.sourceDuration != null) return clip.sourceDuration;
  return clip.waveformData?.duration ?? undefined;
}

/** The sentence for a clip that runs past its source: what must hold, and the values given. */
export function clipPastSourceMessage(
  clip: { offset: number; duration: number },
  sourceDuration: number
): string {
  return (
    `the end in the source (offset + duration) is past the end of the source ` +
    `(${String(sourceDuration)} s): offset ${String(clip.offset)} + duration ${String(clip.duration)}`
  );
}

/** The shortest a clip may become through a trim or a split, in seconds. */
export const MIN_CLIP_DURATION_SECONDS = 0.1;

/** A time in seconds as whole units of the grid. Times less than a unit apart are the same time. */
export function clipTimeUnits(seconds: number): number {
  return Math.round(seconds * CLIP_TIME_UNITS_PER_SECOND);
}

/** Units of the grid as seconds: what an edit stores after computing in units. */
export function clipTimeSeconds(units: number): number {
  return units / CLIP_TIME_UNITS_PER_SECOND;
}

/** Where a clip ends on the timeline, in units: the unit of `start + duration`. */
export function clipEndUnits(clip: { start: number; duration: number }): number {
  return clipTimeUnits(clip.start + clip.duration);
}

/** How long a clip is, in units: from the unit of its start to the unit of its end. */
export function clipDurationUnits(clip: { start: number; duration: number }): number {
  return clipEndUnits(clip) - clipTimeUnits(clip.start);
}

/**
 * Where a clip ends in its source, in units: the unit of its offset plus its
 * length on the grid (`clipDurationUnits`), as every edit (a trim, a split, a
 * carve) counts it (#1064). Not the unit of `offset + duration`: for an
 * offset between two units that can be a unit off, and pick another sample.
 */
export function clipSourceEndUnits(clip: {
  start: number;
  offset: number;
  duration: number;
}): number {
  return clipTimeUnits(clip.offset) + clipDurationUnits(clip);
}

/** A clip's duration fitted to its source (`fitClipToSource`). */
export interface ClipSourceFit {
  /** The duration to build the clip with, in seconds. */
  duration: number;
  /** How far the given duration ran past the end of the source, in units (0 when it did not). */
  overrunUnits: number;
}

/**
 * A clip's duration fitted to a source `sourceSeconds` long, on the
 * clip-time grid: without a `duration`, the rest of the source after the
 * offset; with one that runs past the end of the source (its length on the
 * grid, from its start's unit to its end's, against the units left after
 * the offset's unit: the end in the source as `clipSourceEndUnits` counts
 * it), the rest of the source, and by how much it ran past; otherwise the
 * duration as given. A clip built with "the rest" ends in its source at the
 * source's end to within one grid unit (at large starts its length on the
 * grid can be a unit more or less than the units left). Null when the offset is at
 * or past the end of the source. The one rule of `audioTrack()` and of the arrangement when a
 * loading clip's audio arrives; each decides what an overrun is worth a
 * warning and what nothing left means.
 */
export function fitClipToSource(
  clip: { start: number; offset: number; duration?: number },
  sourceSeconds: number
): ClipSourceFit | null {
  const offsetUnits = clipTimeUnits(clip.offset);
  const sourceUnits = clipTimeUnits(sourceSeconds);
  if (!(offsetUnits < sourceUnits)) return null;
  const rest = sourceUnits - offsetUnits;
  if (clip.duration === undefined) return { duration: clipTimeSeconds(rest), overrunUnits: 0 };
  const wanted = clipDurationUnits({ start: clip.start, duration: clip.duration });
  return wanted > rest
    ? { duration: clipTimeSeconds(rest), overrunUnits: wanted - rest }
    : { duration: clip.duration, overrunUnits: 0 };
}

/** Units as a sample count at `rate`. Dividing by units-per-sample keeps the numbers exact. */
function unitsToSamples(units: number, rate: number): number {
  return Math.round(units / (CLIP_TIME_UNITS_PER_SECOND / rate));
}

/**
 * Where a clip lies on a timeline counted at `rate` (a view's rate, an
 * engine's). Each end is rounded from its own time and the length is their
 * difference, so clips that touch in seconds touch in samples.
 */
export function clipTimelineSamples(
  clip: { start: number; duration: number },
  rate: number
): { startSample: number; durationSamples: number } {
  const startSample = unitsToSamples(clipTimeUnits(clip.start), rate);
  const endSample = unitsToSamples(clipEndUnits(clip), rate);
  return { startSample, durationSamples: endSample - startSample };
}

/**
 * Which samples of its source a clip plays, for a source at `rate` (an
 * `AudioBuffer`'s rate, or the rate of pre-computed peaks). Each end is
 * rounded from its own time; the end is `clipSourceEndUnits`, counted from
 * the parts as the edits count it, so the parts of an edited clip meet in
 * their source at every rate.
 */
export function clipSourceSamples(
  clip: { start: number; offset: number; duration: number },
  rate: number
): { offsetSamples: number; durationSamples: number } {
  const offsetSamples = unitsToSamples(clipTimeUnits(clip.offset), rate);
  const endSample = unitsToSamples(clipSourceEndUnits(clip), rate);
  return { offsetSamples, durationSamples: endSample - offsetSamples };
}
