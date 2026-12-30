/**
 * Fade curve utilities for Web Audio API
 *
 * Pure functions that generate fade curves and apply them to AudioParam.
 * No Tone.js dependency — works with native Web Audio nodes.
 */

import { DEFAULT_FADE_TYPE, isFadeType } from './fadeTypes';
import type { FadeType } from './types';

/**
 * The steps between a curve's points: its points are at `i / (length - 1)`,
 * so the first and last are the fade's ends. A curve of one point has its
 * first value.
 */
function curveScale(length: number): number {
  return Math.max(1, length - 1);
}

/**
 * A ramp's points: `rampGainAt` at `i / (length - 1)`, the ramp the players
 * schedule (`fadeGainAt` reads the same function).
 */
function rampCurve(type: RampType, length: number, fadeIn: boolean): Float32Array {
  const curve = new Float32Array(length);
  const scale = curveScale(length);
  for (let i = 0; i < length; i++) {
    curve[i] = rampGainAt(type, i / scale, fadeIn, 1);
  }
  return curve;
}

/**
 * Generate a linear fade curve: 0 to 1 for a fade-in, 1 to 0 for a fade-out.
 */
export function linearCurve(length: number, fadeIn: boolean): Float32Array {
  return rampCurve('linear', length, fadeIn);
}

/**
 * Generate an exponential fade curve, the ramp the players schedule: from
 * the floor `EXPONENTIAL_FLOOR` (0.001; an exponential cannot start at 0)
 * to 1 for a fade-in, and its mirror for a fade-out.
 */
export function exponentialCurve(length: number, fadeIn: boolean): Float32Array {
  return rampCurve('exponential', length, fadeIn);
}

/**
 * Generate an S-curve (sine-based smooth curve). Its points are at
 * `i / (length - 1)`, so a fade-in runs from exactly 0 to exactly 1 and a
 * fade-out from 1 to 0.
 */
export function sCurveCurve(length: number, fadeIn: boolean): Float32Array {
  const curve = new Float32Array(length);
  const phase = fadeIn ? Math.PI / 2 : -Math.PI / 2;
  const scale = curveScale(length);

  for (let i = 0; i < length; i++) {
    curve[i] = Math.sin((Math.PI * i) / scale - phase) / 2 + 0.5;
  }

  return curve;
}

/**
 * Generate a logarithmic fade curve. Its points are at `i / (length - 1)`,
 * so a fade-in runs from exactly 0 to exactly 1 and a fade-out from 1 to 0.
 */
export function logarithmicCurve(length: number, fadeIn: boolean, base: number = 10): Float32Array {
  const curve = new Float32Array(length);
  const scale = curveScale(length);

  for (let i = 0; i < length; i++) {
    // A fade-out is the fade-in read backwards (its point i is the fade-in's
    // point scale - i), so a curve of one point is 1.
    const x = (fadeIn ? i : scale - i) / scale;
    curve[i] = Math.log(1 + base * x) / Math.log(1 + base);
  }

  return curve;
}

/**
 * Generate a fade curve of the specified type
 */
export function generateCurve(type: FadeType, length: number, fadeIn: boolean): Float32Array {
  switch (type) {
    case 'linear':
      return linearCurve(length, fadeIn);
    case 'exponential':
      return exponentialCurve(length, fadeIn);
    case 'sCurve':
      return sCurveCurve(length, fadeIn);
    case 'logarithmic':
      return logarithmicCurve(length, fadeIn);
    default:
      // Not a fade type (a caller without types): the default curve.
      return generateCurve(DEFAULT_FADE_TYPE, length, fadeIn);
  }
}

/** Points in a value curve (`logarithmic`, `sCurve`). */
const CURVE_POINTS = 10000;
/** The floor of an exponential ramp, which cannot reach 0. */
export const EXPONENTIAL_FLOOR = 0.001;

/** A type to draw or play: the type given, or the default for any other value. */
function curveTypeOf(type: FadeType): FadeType {
  return isFadeType(type) ? type : DEFAULT_FADE_TYPE;
}

/**
 * The unit curves of the value-curve types, one per type and direction:
 * each is the same for every fade, so it is made once. Never handed out:
 * every reader copies the points it needs (`scheduleFadePart` scales them
 * into an array of its own).
 */
const unitCurves = new Map<string, Float32Array>();

function unitCurve(type: FadeType, fadeIn: boolean): Float32Array {
  const key = `${type} ${fadeIn ? 'in' : 'out'}`;
  let curve = unitCurves.get(key);
  if (!curve) {
    curve = generateCurve(type, CURVE_POINTS, fadeIn);
    unitCurves.set(key, curve);
  }
  return curve;
}

type RampType = 'linear' | 'exponential';

/**
 * Whether an exponential fade at a clip's `gain` plays as a line: an
 * exponential ramp runs from the floor up, so a gain at or below it (or one
 * that is not a finite number) would be raised or cannot be ramped to. The
 * one test of it: `scheduleClipFades` schedules with it and `fadeGainAt`
 * draws with it. Not exported from the package.
 */
export function exponentialPlaysAsLine(gain: number): boolean {
  return !(gain > EXPONENTIAL_FLOOR && gain < Infinity);
}

/**
 * A ramp's gain at `f` (0..1) of its length, as a fraction of `gain`: the
 * linear ramp, or the exponential one from the absolute floor to the gain
 * (`floor * (gain / floor) ** f`, over the gain). The one formula of both
 * ramps: `fadeGainAt` and the curve generators read it.
 */
function rampGainAt(type: RampType, f: number, fadeIn: boolean, gain: number): number {
  if (type === 'linear') return fadeIn ? f : 1 - f;
  const floor = EXPONENTIAL_FLOOR / gain;
  return fadeIn ? floor ** (1 - f) : floor ** f;
}

/**
 * The gain of a clip's whole fade at `fraction` of its length, as a
 * fraction of the clip's `gain` (0 to 1 for a fade-in, 1 to 0 for a
 * fade-out), as it is played: the ramp of a `linear` fade; the ramp of an
 * `exponential` one, which runs from the absolute floor `EXPONENTIAL_FLOOR`
 * whatever the gain, and is a line at a gain at or below the floor (as
 * `scheduleClipFades` plays it); the value curve of the others, read
 * between its points as the browser reads it. Only an exponential fade
 * depends on the gain (default 1). A type that is not a fade type is
 * `DEFAULT_FADE_TYPE`; `fraction` is held to 0..1. The views draw a fade
 * with it, so the drawn curve is the heard one.
 */
export function fadeGainAt(
  type: FadeType,
  fraction: number,
  fadeIn: boolean,
  gain: number = 1
): number {
  const f = fraction > 0 ? Math.min(fraction, 1) : 0;
  const curveType = curveTypeOf(type);
  // The scheduler's rule (`scheduleFade`): an exponential ramp at or below
  // its floor would raise the clip, so it is a line.
  if (curveType === 'linear' || (curveType === 'exponential' && exponentialPlaysAsLine(gain))) {
    return rampGainAt('linear', f, fadeIn, gain);
  }
  if (curveType === 'exponential') return rampGainAt('exponential', f, fadeIn, gain);
  return unitGainAt(unitCurve(curveType, fadeIn), f);
}

/**
 * A unit curve's value at `f` (0..1) of its length, read between its points
 * as the browser reads a value curve. `fadeGainAt` and a curve continued
 * from part-way (`scheduleFadePart`) read it.
 */
function unitGainAt(unit: Float32Array, f: number): number {
  const at = f * (CURVE_POINTS - 1);
  const index = Math.floor(at);
  if (index >= CURVE_POINTS - 1) return unit[CURVE_POINTS - 1];
  return unit[index] + (unit[index + 1] - unit[index]) * (at - index);
}

/**
 * Schedule a fade, or the rest of one, on an AudioParam. The one place a
 * fade's events are written: `applyFadeIn`, `applyFadeOut` and
 * `scheduleClipFades` all end here. Not exported from the package.
 *
 * @param fadeIn - Which way the curve bends (a fade-in's shape or a fade-out's).
 * @param time - When this part starts (AudioContext time).
 * @param remaining - Seconds from `time` to the fade's end.
 * @param from - The WHOLE fade's first value.
 * @param to - The whole fade's last value.
 * @param progress - How much of the whole fade is already past at `time`,
 *   from 0 (all of it is scheduled) to below 1. The part scheduled is the
 *   rest of the same curve, not a new one between the value reached and `to`.
 * @returns The time the fade ends: the one sum every event of it uses, so
 *   what is scheduled next can be placed at or after it exactly.
 */
export function scheduleFadePart(
  param: AudioParam,
  fadeIn: boolean,
  type: FadeType,
  time: number,
  remaining: number,
  from: number,
  to: number,
  progress: number = 0
): number {
  const end = time + remaining;
  if (!(end > time)) {
    // A rest shorter than one step of the double at `time` ends where it
    // starts: no ramp or curve has room (WebKit refuses a curve of no
    // length, "Events are overlapping"), so the fade's last value is set.
    param.setValueAtTime(to, time);
    return end;
  }
  if (type === 'linear') {
    param.setValueAtTime(from + (to - from) * progress, time);
    param.linearRampToValueAtTime(to, end);
  } else if (type === 'exponential') {
    // The ramp runs between the floored ends; its value part-way is on the
    // same exponential.
    const start = Math.max(from, EXPONENTIAL_FLOOR);
    const finish = Math.max(to, EXPONENTIAL_FLOOR);
    param.setValueAtTime(start * Math.pow(finish / start, progress), time);
    param.exponentialRampToValueAtTime(finish, end);
  } else {
    // A value curve: the unit curve scaled, or the rest of it from `progress`.
    const unit = unitCurve(curveTypeOf(type), fadeIn);
    const low = fadeIn ? from : to;
    const range = fadeIn ? to - from : from - to;
    param.setValueCurveAtTime(curveRest(unit, progress, low, range), time, remaining);
  }
  return end;
}

/**
 * The points of a value curve from `progress` of the way to its end, each
 * `low + value * range`: as many points as the unit curve has from
 * `progress` on, spread evenly over the rest and read from the unit curve
 * (`unitGainAt`, as `fadeGainAt` reads it), so the first is the fade's
 * value at `progress` exactly and the last its end. A whole curve
 * (`progress` 0) is the unit curve's points. Always a new array (the unit
 * curve is never handed out), at least two points.
 */
function curveRest(unit: Float32Array, progress: number, low: number, range: number): Float32Array {
  if (!(progress > 0)) {
    // A whole curve: the unit curve's points, the same values the loop below
    // reads at their own positions, without reading between them (a clip
    // start schedules this in about a third of the time).
    const values = new Float32Array(CURVE_POINTS);
    for (let i = 0; i < CURVE_POINTS; i++) values[i] = low + unit[i] * range;
    return values;
  }
  // Below 1, `progress` leaves at least two points.
  const count = Math.max(2, CURVE_POINTS - Math.floor(progress * (CURVE_POINTS - 1)));
  const span = 1 - progress;
  const values = new Float32Array(count);
  for (let j = 0; j < count; j++) {
    const f = j === count - 1 ? 1 : progress + span * (j / (count - 1));
    values[j] = low + unitGainAt(unit, f) * range;
  }
  return values;
}

/**
 * Apply a fade in to an AudioParam
 *
 * @param param - The AudioParam to apply the fade to (usually gain)
 * @param startTime - When the fade starts (in seconds, AudioContext time)
 * @param duration - Duration of the fade in seconds
 * @param type - Type of fade curve (default: `DEFAULT_FADE_TYPE`, logarithmic)
 * @param startValue - Starting value (default: 0)
 * @param endValue - Ending value (default: 1)
 */
export function applyFadeIn(
  param: AudioParam,
  startTime: number,
  duration: number,
  type: FadeType = DEFAULT_FADE_TYPE,
  startValue: number = 0,
  endValue: number = 1
): void {
  if (duration <= 0) return;
  scheduleFadePart(param, true, type, startTime, duration, startValue, endValue);
}

/**
 * Apply a fade out to an AudioParam
 *
 * @param param - The AudioParam to apply the fade to (usually gain)
 * @param startTime - When the fade starts (in seconds, AudioContext time)
 * @param duration - Duration of the fade in seconds
 * @param type - Type of fade curve (default: `DEFAULT_FADE_TYPE`, logarithmic)
 * @param startValue - Starting value (default: 1)
 * @param endValue - Ending value (default: 0)
 */
export function applyFadeOut(
  param: AudioParam,
  startTime: number,
  duration: number,
  type: FadeType = DEFAULT_FADE_TYPE,
  startValue: number = 1,
  endValue: number = 0
): void {
  if (duration <= 0) return;
  scheduleFadePart(param, false, type, startTime, duration, startValue, endValue);
}
