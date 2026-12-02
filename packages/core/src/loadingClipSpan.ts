/**
 * Where a clip that is still loading lies on the timeline (#859).
 *
 * The one rule for it: the React placeholder is drawn there, and the engine's
 * moves, trims and entry checks collide with it. Its length is known from a
 * `duration`, or from pre-computed peaks (the rest of the file after
 * `offset`); with both, the shorter. Without either only its start is known.
 */

import type { LoadingClip, WaveformDataObject } from './types/clip';
import { durationSamplesFromSeconds } from './utils/conversions';

/** A loading clip's place in samples. `endSample` is null when its length is not known yet. */
export interface LoadingClipSpan {
  startSample: number;
  endSample: number | null;
}

/**
 * Not given, or a finite number of seconds >= 0. `null` (plain JavaScript,
 * JSON) is not given, as the engine reads it when it makes the loaded clip.
 */
function isTime(value: number | null | undefined): boolean {
  return value == null || (Number.isFinite(value) && value >= 0);
}

/** The length in seconds the peaks cover, or undefined when they are missing or not usable. */
function peaksSeconds(data: WaveformDataObject | undefined): number | undefined {
  if (!data) return undefined;
  const ok =
    Number.isFinite(data.sample_rate) &&
    data.sample_rate > 0 &&
    Number.isFinite(data.duration) &&
    data.duration >= 0;
  return ok ? data.duration : undefined;
}

/**
 * The span of `clip` in samples at `sampleRate` (the rate its audio will be
 * decoded at), or null when its start or the rate is not usable. Both ends
 * are rounded from their own time, as every clip built from seconds is
 * (`durationSamplesFromSeconds`), so clips that touch in seconds touch in
 * samples. When the length cannot be told (no duration and no usable peaks,
 * or a duration, offset or peaks that leave no usable length) `endSample` is
 * null: the clip still holds its start.
 */
export function loadingClipSpan(clip: LoadingClip, sampleRate: number): LoadingClipSpan | null {
  if (!(Number.isFinite(sampleRate) && sampleRate > 0)) return null;
  if (!isTime(clip.start)) return null;
  const start = clip.start ?? 0;
  const startSample = Math.round(start * sampleRate);
  if (!Number.isSafeInteger(startSample)) return null;
  const unknown: LoadingClipSpan = { startSample, endSample: null };

  // A null duration is "not given": plain JavaScript or JSON input can carry one.
  const duration = (clip.duration as number | null | undefined) ?? undefined;
  if (!isTime(clip.offset)) return unknown;
  if (duration !== undefined && !(Number.isFinite(duration) && duration > 0)) return unknown;

  const fileSeconds = peaksSeconds(clip.waveformData);
  const rest = fileSeconds === undefined ? undefined : fileSeconds - (clip.offset ?? 0);
  const seconds =
    duration === undefined ? rest : rest === undefined ? duration : Math.min(duration, rest);
  if (seconds === undefined) return unknown;

  const endSample = startSample + durationSamplesFromSeconds(start, seconds, sampleRate);
  if (!Number.isSafeInteger(endSample) || endSample - startSample < 1) return unknown;
  return { startSample, endSample };
}
