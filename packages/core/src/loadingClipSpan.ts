/**
 * Where a clip that is still loading lies on the timeline (#859).
 *
 * The one rule for it: the React placeholder is drawn there, and the engine's
 * moves, trims and entry checks collide with it. Its length is known from a
 * `duration`, or from pre-computed peaks (the rest of the file after
 * `offset`); with both, the shorter. Without either only its start is known.
 */

import type { LoadingClip, WaveformDataObject } from './types/clip';
import { CLIP_TIME_LIMIT_UNITS, clipTimeSeconds, clipTimeUnits } from './clipTime';
import { isPositiveFinite } from './positiveFinite';

/** A loading clip's place on the timeline, in seconds. `end` is null when its length is not known yet. */
export interface LoadingClipSpan {
  start: number;
  end: number | null;
}

/**
 * Not given, or a finite number of seconds >= 0. `null` (plain JavaScript,
 * JSON) is not given, as the engine reads it when it makes the loaded clip.
 */
function isTime(value: number | null | undefined): boolean {
  return value == null || (Number.isFinite(value) && value >= 0);
}

/**
 * The length in seconds pre-computed peaks cover, or `undefined` when they are
 * missing or cannot be used: a sample rate or a scale that is not a finite
 * number above 0, or a duration that is not a finite number of 0 or more. The
 * one rule for whether peaks can be used: `loadingClipSpan` reads a loading
 * clip's length with it, and `usableWaveformData` asks it whether a clip can be
 * drawn from its `waveformData`. Peaks that cannot be drawn give no length
 * either.
 */
export function waveformDataSeconds(data: WaveformDataObject | undefined): number | undefined {
  if (!data) return undefined;
  const ok =
    isPositiveFinite(data.sample_rate) &&
    isPositiveFinite(data.scale) &&
    Number.isFinite(data.duration) &&
    data.duration >= 0;
  return ok ? data.duration : undefined;
}

/**
 * The span of `clip` in seconds, or null when its start is not usable (also
 * a start at or past `CLIP_TIME_LIMIT_SECONDS`). The end is the grid unit of
 * start + length, as a loaded clip's is, so clips that touch stay touching.
 * When the length cannot be told (no duration and no usable peaks, or a
 * duration, offset or peaks that leave no usable length, an offset or an end
 * at or past the limit, on the timeline or in the source) `end` is null: the
 * clip still holds its start.
 */
export function loadingClipSpan(clip: LoadingClip): LoadingClipSpan | null {
  if (!isTime(clip.start)) return null;
  const start = clip.start ?? 0;
  const startUnits = clipTimeUnits(start);
  if (!(startUnits < CLIP_TIME_LIMIT_UNITS)) return null;
  const unknown: LoadingClipSpan = { start, end: null };

  // A null duration is "not given": plain JavaScript or JSON input can carry one.
  const duration = (clip.duration as number | null | undefined) ?? undefined;
  if (!isTime(clip.offset)) return unknown;
  const offset = clip.offset ?? 0;
  const offsetUnits = clipTimeUnits(offset);
  if (duration !== undefined && !isPositiveFinite(duration)) return unknown;

  const fileSeconds = waveformDataSeconds(clip.waveformData);
  const rest = fileSeconds === undefined ? undefined : fileSeconds - offset;
  const seconds =
    duration === undefined ? rest : rest === undefined ? duration : Math.min(duration, rest);
  if (seconds === undefined) return unknown;

  // The end as a loaded clip's is counted (`clipEndUnits`): the unit of start + length.
  const endUnits = clipTimeUnits(start + seconds);
  if (!(endUnits < CLIP_TIME_LIMIT_UNITS) || endUnits - startUnits < 1) return unknown;
  // The end in the source too, as a loaded clip's is limited (clipTimeOverLimit);
  // an offset at or past the limit fails here, as the length is a unit or more.
  if (!(offsetUnits + (endUnits - startUnits) < CLIP_TIME_LIMIT_UNITS)) return unknown;
  return { start, end: clipTimeSeconds(endUnits) };
}
