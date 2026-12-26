/**
 * A clip's fade envelope on its gain AudioParam.
 *
 * One function for every player and every export: the native player
 * (`@dawcore/transport`'s ClipPlayer), the Tone player (playout's
 * ToneTrack), the media element player (MediaElementTrack) and the two
 * offline exports (dawcore's `exportAudio()`, browser's `useExportWav`). So
 * all of them place a clip's fades by the same code: the fade-in starts at
 * the clip's start, the fade-out ends at the clip's end, and a source that
 * starts part-way into the clip (a seek, a loop wrap, an export window)
 * continues each fade from where it had got to.
 */

import { exponentialPlaysAsLine, scheduleFadePart } from './fades';
import { DEFAULT_FADE_TYPE } from './fadeTypes';
import type { Fade, FadeType } from './types';
import { isPositiveFinite } from './positiveFinite';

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
  /**
   * Seconds of the clip that pass per second of the context's clock (a media
   * element's `playbackRate`). Default 1. `clipDuration`, `elapsed` and the
   * fades' durations are seconds of the clip: at rate 2 a fade of 2 s lasts
   * 1 s on the clock and still covers the same part of the clip. A rate that
   * is not a finite number above 0 (0, where the clip stands still; below
   * 0, where it goes backwards) holds the gain at the envelope's value at
   * `elapsed`, and so does one so close to 0 that a clip time divided by it
   * is no longer finite.
   */
  rate?: number;
}

/**
 * The schedule on the context's clock: every clip time divided by the rate.
 * A fade that is no fade (see `fadeSeconds`) stays no fade.
 */
function onTheClock(schedule: ClipFadeSchedule, rate: number): ClipFadeSchedule {
  const atRate = (fade: Fade | null | undefined) =>
    fade ? { ...fade, duration: fadeSeconds(fade) / rate } : fade;
  return {
    ...schedule,
    rate: undefined,
    clipDuration: schedule.clipDuration / rate,
    elapsed: (schedule.elapsed ?? 0) / rate,
    fadeIn: atRate(schedule.fadeIn),
    fadeOut: atRate(schedule.fadeOut),
  };
}

/**
 * Whether a finite clip time became infinite on the clock: a rate so close
 * to 0 that the clip, like one at rate 0, does not move forward.
 */
function overflows(schedule: ClipFadeSchedule, clock: ClipFadeSchedule): boolean {
  const pairs: [number | undefined, number | undefined][] = [
    [schedule.clipDuration, clock.clipDuration],
    [schedule.elapsed, clock.elapsed],
    [schedule.fadeIn?.duration, clock.fadeIn?.duration],
    [schedule.fadeOut?.duration, clock.fadeOut?.duration],
  ];
  return pairs.some(([before, after]) => Number.isFinite(before) && !Number.isFinite(after));
}

/**
 * The envelope's gain at `elapsed`: the first value the envelope schedules
 * from there, read from a param that only records, so it comes from the
 * same code that schedules the envelope.
 */
function gainAtElapsed(schedule: ClipFadeSchedule): number {
  let value: number | undefined;
  const first = (v: number) => {
    if (value === undefined) value = v;
  };
  const recorder = {
    setValueAtTime: (v: number) => first(v),
    setValueCurveAtTime: (values: ArrayLike<number>) => first(values[0]),
    linearRampToValueAtTime: () => {},
    exponentialRampToValueAtTime: () => {},
  };
  // At time 0: the values do not depend on the start time, and a fade part
  // too short for the double at a late start time is no part there (it
  // sets its last value, `scheduleFadePart`), which is not its value at
  // `elapsed`.
  scheduleClipFades(recorder as unknown as AudioParam, {
    ...schedule,
    startTime: 0,
    now: undefined,
    rate: undefined,
  });
  // The caller has checked that the start is finite: a first value is always
  // scheduled.
  return value as number;
}

function fadeSeconds(fade: Fade | null | undefined): number {
  const duration = fade?.duration;
  return isPositiveFinite(duration) ? duration : 0;
}

/**
 * The lengths of a clip's fades as they are played and drawn: in seconds from
 * `clipFadeLengths`, in whole pixels from `clipFadePixelWidths`.
 */
export interface ClipFadeLengths {
  /** The fade-in's length; 0 is no fade-in. */
  readonly fadeIn: number;
  /** The fade-out's length; 0 is no fade-out. */
  readonly fadeOut: number;
}

/**
 * The lengths a clip's fades play at, and are drawn at, in seconds: the rule
 * of `scheduleClipFades`, which every player and export uses, and of both
 * editors' fade drawings.
 *
 * - A fade whose duration is not a finite number above 0 (or no fade) is 0.
 * - Fades that together are longer than the clip are shortened in
 *   proportion, so they meet and do not overlap.
 * - A `clipDuration` of `Infinity` is a clip with no end (a stream): its
 *   fade-in is kept, it has no fade-out.
 * - A `clipDuration` that is not a number of 0 or more (`NaN`, below 0) has
 *   no fades.
 */
export function clipFadeLengths(
  clipDuration: number,
  fadeIn: Fade | null | undefined,
  fadeOut: Fade | null | undefined
): ClipFadeLengths {
  if (!(clipDuration >= 0)) return { fadeIn: 0, fadeOut: 0 };
  const inSeconds = fadeSeconds(fadeIn);
  // A clip with no end has no fade-out.
  const outSeconds = clipDuration === Infinity ? 0 : fadeSeconds(fadeOut);
  const total = inSeconds + outSeconds;
  if (total <= clipDuration) return { fadeIn: inSeconds, fadeOut: outSeconds };
  const ratio = clipDuration / total;
  return { fadeIn: inSeconds * ratio, fadeOut: outSeconds * ratio };
}

/**
 * The drawn widths, in whole pixels, of a clip's fades on a timeline of
 * `samplesPerPixel` samples of `sampleRate` per pixel: each fade's
 * `clipFadeLengths` length in samples over the zoom, rounded down. Both
 * editors' fade drawings in time mode use it, so they draw a fade the same
 * width; each width comes from the fade's own length, never from the
 * difference of two times on the timeline (that difference can be a step of
 * the double under the length, and its floor a pixel narrower). A width that
 * is not a finite number (a `sampleRate` or `samplesPerPixel` that is not a
 * number above 0) is 0.
 */
export function clipFadePixelWidths(
  clipDuration: number,
  fadeIn: Fade | null | undefined,
  fadeOut: Fade | null | undefined,
  sampleRate: number,
  samplesPerPixel: number
): ClipFadeLengths {
  const lengths = clipFadeLengths(clipDuration, fadeIn, fadeOut);
  const pixels = (seconds: number): number => {
    const width = Math.floor((seconds * sampleRate) / samplesPerPixel);
    return Number.isFinite(width) && width > 0 ? width : 0;
  };
  return { fadeIn: pixels(lengths.fadeIn), fadeOut: pixels(lengths.fadeOut) };
}

/**
 * Schedule one fade of a clip, or the rest of it, starting at `time`.
 *
 * @param fadeDuration - The whole fade's length in seconds.
 * @param past - Seconds of the fade already past at `time`: 0 for a whole
 *   fade, and less than `fadeDuration`.
 * @returns The time the fade ends (see `scheduleFadePart`).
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
  // would be raised to it, so its fades are lines (the rule `fadeGainAt`
  // draws with).
  const type = fadeType === 'exponential' && exponentialPlaysAsLine(gain) ? 'linear' : fadeType;
  return scheduleFadePart(
    param,
    fadeIn,
    type,
    time,
    fadeDuration - past,
    fadeIn ? 0 : gain,
    fadeIn ? gain : 0,
    past / fadeDuration
  );
}

/**
 * Schedule a clip's fades on its gain param for one start of its source.
 *
 * The fades play at `clipFadeLengths`: fades that together are longer than
 * the clip are shortened in proportion. A fade whose duration is not a finite number above 0 is no fade. A
 * `startTime` that is not finite schedules nothing; an `elapsed` that is
 * `NaN` or `Infinity` (a negative one, `-Infinity` included, counts as 0), or
 * a `clipDuration` that is `NaN` or `-Infinity`, sets the gain at the start,
 * with no fades. A `clipDuration` of `Infinity` is a clip with no
 * end (a stream in a media element): its fade-in plays, it has no fade-out.
 * A `rate` other than 1 puts the clip's times on the clock (see
 * `ClipFadeSchedule.rate`).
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
  const rate = schedule.rate ?? 1;
  if (rate !== 1) {
    const clock = isPositiveFinite(rate) ? onTheClock(schedule, rate) : null;
    if (clock && !overflows(schedule, clock)) {
      scheduleClipFades(param, clock);
    } else {
      param.setValueAtTime(gainAtElapsed(schedule), startTime);
    }
    return;
  }
  const elapsed = Math.max(0, schedule.elapsed ?? 0);

  const hasLength = clipDuration === Infinity || Number.isFinite(clipDuration);
  const { fadeIn: fadeInDuration, fadeOut: fadeOutDuration } = clipFadeLengths(
    clipDuration,
    schedule.fadeIn,
    schedule.fadeOut
  );
  const noFades = fadeInDuration === 0 && fadeOutDuration === 0;
  if (gain === 0 || noFades || !hasLength || !Number.isFinite(elapsed)) {
    param.setValueAtTime(gain, startTime);
    return;
  }

  // Seconds from this start until the fade-out begins; negative when the
  // start is inside it (the fade-in is over by then: the two do not overlap).
  const untilFadeOut = clipDuration - fadeOutDuration - elapsed;
  const fadeOutType = schedule.fadeOut?.type ?? DEFAULT_FADE_TYPE;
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
    const type = schedule.fadeIn?.type ?? DEFAULT_FADE_TYPE;
    fadeInEnd = scheduleFade(param, true, type, startTime, fadeInDuration, elapsed, gain);
  } else {
    param.setValueAtTime(gain, startTime);
  }

  if (fadeOutDuration > 0) {
    const time = Math.max(startTime + untilFadeOut, fadeInEnd);
    scheduleFade(param, false, fadeOutType, time, fadeOutDuration, 0, gain);
  }
}

/**
 * `scheduleClipFades` for a clip on a LIVE context (a player, not an offline
 * render), on a gain param that may have an earlier start's envelope on it.
 *
 * - What is scheduled on the param is cancelled first. In Firefox a value curve
 *   that has begun cannot be (it plays on, and the param refuses every other
 *   value until its end): schedule a clip again on a new gain node.
 * - `now` is the context's `currentTime`: a start already past starts now.
 * - A schedule the browser refuses is made once more from a clean param with
 *   the clock read again (in Chromium `currentTime` advances within one
 *   task, which was run; so a late value curve could be clamped past the
 *   `now` that was read, into the event after it, which was read, not run).
 *   Refused twice, the clip stays at its gain without fades, with a warning:
 *   one clip's fades never stop the player. (A gain that is not a finite
 *   number is refused too, and is not written to the param.)
 *
 * @param clipLabel - Names the clip in the warning, e.g. `clipId "a"`.
 */
export function scheduleLiveClipFades(
  param: AudioParam,
  context: { readonly currentTime: number },
  schedule: Omit<ClipFadeSchedule, 'now'>,
  clipLabel: string
): void {
  const attempt = (): void => {
    param.cancelScheduledValues(0);
    scheduleClipFades(param, { ...schedule, now: context.currentTime });
  };
  try {
    attempt();
  } catch {
    try {
      attempt();
    } catch (err) {
      console.warn(
        '[waveform-playlist] could not schedule the fades of ' +
          clipLabel +
          ' — it plays without them: ' +
          String(err)
      );
      param.cancelScheduledValues(0);
      if (Number.isFinite(schedule.gain)) param.value = schedule.gain;
    }
  }
}
