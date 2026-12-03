/**
 * A clip's fade envelope on its gain AudioParam.
 *
 * One function for the native player (`@dawcore/transport`'s ClipPlayer) and
 * dawcore's offline export, so those two place a clip's fades by the same
 * code: the fade-in starts at the clip's start, the fade-out ends at the
 * clip's end, and a source that starts part-way into the clip (a seek, a
 * loop wrap, an export window) continues each fade from where it had got to.
 */

import { applyFadeIn, applyFadeOut, generateCurve } from './fades';
import type { Fade, FadeType } from './types';

/** What `scheduleClipFades` needs to know about one start of a clip's source. */
export interface ClipFadeSchedule {
  /** Context time at which the clip's source starts. */
  startTime: number;
  /**
   * The clip's whole length in seconds. Not what remains of it, and not a
   * length shortened by a loop end or an export window: the fade-out is
   * placed against the clip's own end.
   */
  clipDuration: number;
  /** The clip's gain: the level between the fades. */
  gain: number;
  /** Seconds of the clip already past at `startTime` (a start mid-clip). Default 0. */
  elapsed?: number;
  /**
   * The context's `currentTime`, for a live context. A source told to start
   * in the past starts now, and so does its envelope: without this the
   * browser moves a late value curve to now on its own, into whatever is
   * scheduled after it, and refuses that.
   */
  now?: number;
  fadeIn?: Fade | null;
  fadeOut?: Fade | null;
}

/** Points in a full value curve, as in `applyFadeIn` / `applyFadeOut`. */
const CURVE_POINTS = 10000;
/** The floor of an exponential ramp, which cannot reach 0 (as in `applyFadeIn`). */
const EXPONENTIAL_FLOOR = 0.001;

function fadeSeconds(fade: Fade | null | undefined): number {
  const duration = fade?.duration;
  return typeof duration === 'number' && Number.isFinite(duration) && duration > 0 ? duration : 0;
}

/**
 * Schedule one fade, or the rest of it, starting at `time`.
 *
 * @param fadeDuration - The whole fade's length in seconds.
 * @param past - Seconds of the fade already past at `time`, 0 for a whole fade.
 * @returns The time the fade ends: the one sum every event of it uses, so
 *   what is scheduled next can be placed at or after it exactly.
 */
function scheduleFade(
  param: AudioParam,
  fadeIn: boolean,
  fadeType: FadeType,
  time: number,
  fadeDuration: number,
  past: number,
  gain: number
): number {
  // An exponential ramp cannot go below its floor: a clip quieter than that
  // would be raised to it, so its fades are lines.
  const type = fadeType === 'exponential' && gain <= EXPONENTIAL_FLOOR ? 'linear' : fadeType;
  const apply = fadeIn ? applyFadeIn : applyFadeOut;
  const from = fadeIn ? 0 : gain;
  const to = fadeIn ? gain : 0;
  const remaining = fadeDuration - past;
  const end = time + remaining;
  if (past <= 0) {
    apply(param, time, remaining, type, from, to);
    return end;
  }
  const progress = past / fadeDuration;

  if (type === 'linear') {
    apply(param, time, remaining, type, from + (to - from) * progress, to);
    return end;
  }
  if (type === 'exponential') {
    // The ramp runs between the floored ends; its value part-way is on the
    // same exponential, so the rest of the ramp continues the same curve.
    const start = Math.max(from, EXPONENTIAL_FLOOR);
    const finish = Math.max(to, EXPONENTIAL_FLOOR);
    apply(param, time, remaining, type, start * Math.pow(finish / start, progress), to);
    return end;
  }
  // A value curve: the rest of the same points.
  const unit = generateCurve(type, CURVE_POINTS, fadeIn);
  const first = Math.min(Math.floor(progress * (CURVE_POINTS - 1)), CURVE_POINTS - 2);
  const rest = new Float32Array(CURVE_POINTS - first);
  for (let i = 0; i < rest.length; i++) {
    rest[i] = unit[first + i] * gain;
  }
  param.setValueCurveAtTime(rest, time, remaining);
  return end;
}

/**
 * Schedule a clip's fades on its gain param for one start of its source.
 *
 * Fades that together are longer than the clip are shortened in proportion.
 * A fade whose duration is not a finite number above 0 is no fade. A
 * `startTime` that is not finite schedules nothing; a `clipDuration` or
 * `elapsed` that is not finite sets the gain at the start, with no fades.
 * The param is expected to have nothing scheduled at or after `startTime`
 * (a fresh gain node, or one whose automation was cancelled).
 */
export function scheduleClipFades(param: AudioParam, schedule: ClipFadeSchedule): void {
  const { clipDuration, gain } = schedule;
  const startTime =
    schedule.now !== undefined && schedule.now > schedule.startTime
      ? schedule.now
      : schedule.startTime;
  if (!Number.isFinite(startTime)) return;
  const elapsed = Math.max(0, schedule.elapsed ?? 0);

  let fadeInDuration = fadeSeconds(schedule.fadeIn);
  let fadeOutDuration = fadeSeconds(schedule.fadeOut);
  const noFades = fadeInDuration === 0 && fadeOutDuration === 0;
  if (gain === 0 || noFades || !Number.isFinite(clipDuration) || !Number.isFinite(elapsed)) {
    param.setValueAtTime(gain, startTime);
    return;
  }
  if (fadeInDuration + fadeOutDuration > clipDuration) {
    const ratio = clipDuration / (fadeInDuration + fadeOutDuration);
    fadeInDuration *= ratio;
    fadeOutDuration *= ratio;
  }

  // Seconds from this start until the fade-out begins; negative when the
  // start is inside it (the fade-in is over by then: the two do not overlap).
  const untilFadeOut = clipDuration - fadeOutDuration - elapsed;
  const fadeOutType = schedule.fadeOut?.type ?? 'linear';
  if (fadeOutDuration > 0 && untilFadeOut < 0) {
    // The rest of the fade-out is all there is to schedule.
    const past = -untilFadeOut;
    if (past < fadeOutDuration) {
      scheduleFade(param, false, fadeOutType, startTime, fadeOutDuration, past, gain);
    } else {
      param.setValueAtTime(0, startTime);
    }
    return;
  }

  // The fade-out never starts before the fade-in's last event: a value
  // curve that overlaps another event is refused by the browser, and two
  // sums for one time can differ by a rounding step.
  let fadeInEnd = startTime;
  if (fadeInDuration > 0 && elapsed < fadeInDuration) {
    const type = schedule.fadeIn?.type ?? 'linear';
    fadeInEnd = scheduleFade(param, true, type, startTime, fadeInDuration, elapsed, gain);
  } else {
    param.setValueAtTime(gain, startTime);
  }

  if (fadeOutDuration > 0) {
    const time = Math.max(startTime + untilFadeOut, fadeInEnd);
    scheduleFade(param, false, fadeOutType, time, fadeOutDuration, 0, gain);
  }
}
