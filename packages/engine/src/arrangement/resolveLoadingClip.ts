/**
 * A loading clip and its decoded audio become an `AudioClip`.
 *
 * The clip keeps its times in seconds as they were given (one cut where the
 * next clip starts gets its start and length on the clip-time grid), its id
 * and its display fields. A duration that runs past the end of the audio is cut to
 * it, with one warning per loading-clip object. A clip that cannot be made
 * (its numbers are not usable) is not left out: the caller gets the reason
 * and keeps the loading clip. One with nothing of its audio left after its
 * offset is `removed` (maintainer, #859): the arrangement takes it out of
 * every state. Never throws.
 */

import {
  CLIP_TIME_UNITS_PER_SECOND,
  clipDurationUnits,
  clipSourceSamples,
  clipTimeLimitMessage,
  clipTimeOverLimit,
  clipTimeSeconds,
  clipTimeUnits,
  createClipFromSeconds,
  fadeProblem,
  fitClipToSource,
  isPositiveFinite,
  loadingClipSpan,
  shownValue,
} from '@waveform-playlist/core';
import type { AudioClip, ClipId, LoadingClip } from '@waveform-playlist/core';

/**
 * What a loading clip becomes with its audio: a loaded clip; a clip that
 * cannot be made (it stays loading, its source shows failed with the reason);
 * or, when nothing of the audio is left after its offset, a clip that is
 * removed from the tracks (maintainer, #859).
 */
export type ResolvedLoadingClip = { clip: AudioClip } | { unusable: string } | { removed: string };

/** `fitDuration`'s answer when the offset is at or past the end of the audio. */
const NOTHING_LEFT = Symbol('nothing left');

/** Messages already written, per loading-clip object, for the life of the page. */
const warned = new WeakMap<LoadingClip, Set<string>>();

function label(loading: LoadingClip): string {
  return `clip "${loading.id}"`;
}

function warnOnce(loading: LoadingClip, message: string): void {
  const seen = warned.get(loading) ?? new Set<string>();
  warned.set(loading, seen);
  if (seen.has(message)) return;
  seen.add(message);
  console.warn(`[waveform-playlist] ${label(loading)}: ${message}`);
}

const isNonNegative = (n: number): boolean => Number.isFinite(n) && n >= 0;

/** The clip's duration; `null` (plain JavaScript, JSON) is a duration that was not given. */
function givenDuration(loading: LoadingClip): number | undefined {
  return loading.duration ?? undefined;
}

/** What is wrong with the loading clip's own numbers, or null. */
function fieldProblem(loading: LoadingClip): string | null {
  if (!isNonNegative(loading.start ?? 0)) {
    return `start must be a finite number of seconds >= 0, got ${shownValue(loading.start)}`;
  }
  if (!isNonNegative(loading.offset ?? 0)) {
    return `offset must be a finite number of seconds >= 0, got ${shownValue(loading.offset)}`;
  }
  const duration = givenDuration(loading);
  if (duration !== undefined && !isPositiveFinite(duration)) {
    return `duration must be a positive, finite number of seconds, got ${shownValue(duration)}`;
  }
  if (loading.gain != null && !isNonNegative(loading.gain)) {
    return `gain must be a finite number >= 0, got ${shownValue(loading.gain)}`;
  }
  const fadeInErr = fadeProblem(loading.fadeIn, 'fadeIn');
  if (fadeInErr) return fadeInErr;
  const fadeOutErr = fadeProblem(loading.fadeOut, 'fadeOut');
  if (fadeOutErr) return fadeOutErr;
  return null;
}

/**
 * The clip's duration in seconds against a source `source` seconds long, or
 * what is wrong (`fitClipToSource`, the rule `audioTrack()` fits by too).
 * `rate` is the buffer's: a cut more than one of its samples long warns.
 */
function fitDuration(
  loading: LoadingClip,
  start: number,
  offset: number,
  source: number,
  rate: number
): { seconds: number } | { problem: string } | typeof NOTHING_LEFT {
  const duration = givenDuration(loading);
  const fitted = fitClipToSource({ start, offset, duration }, source);
  if (!fitted) return NOTHING_LEFT;
  if (
    duration !== undefined &&
    clipSourceSamples({ start, offset: 0, duration }, rate).durationSamples < 1
  ) {
    return { problem: 'duration is shorter than one sample' };
  }
  // More than one sample of the buffer past its end.
  if (fitted.overrunUnits > CLIP_TIME_UNITS_PER_SECOND / rate) {
    warnOnce(loading, 'duration runs past the end of the audio and was cut to it');
  }
  return { seconds: fitted.duration };
}

function convert(
  loading: LoadingClip,
  buffer: AudioBuffer
): AudioClip | string | typeof NOTHING_LEFT {
  const rate = buffer?.sampleRate;
  if (!(isPositiveFinite(rate) && buffer.length >= 1)) {
    return 'the decoded buffer is empty or has no usable sample rate';
  }
  const problem = fieldProblem(loading);
  if (problem) return problem;
  const start = loading.start ?? 0;
  const offset = loading.offset ?? 0;
  // Start and offset first: the length is fitted from the offset.
  const startOrOffset = clipTimeOverLimit({ start, offset, duration: 0 });
  if (startOrOffset !== null) {
    return clipTimeLimitMessage(startOrOffset, { start, offset, duration: 0 });
  }
  const fitted = fitDuration(loading, start, offset, buffer.duration, rate);
  if (fitted === NOTHING_LEFT) return NOTHING_LEFT;
  if ('problem' in fitted) return fitted.problem;
  // Cut to the end of the audio, less than a unit can be left: no clip.
  if (clipDurationUnits({ start, duration: fitted.seconds }) < 1) return NOTHING_LEFT;
  const fittedTimes = { start, offset, duration: fitted.seconds };
  const end = clipTimeOverLimit(fittedTimes);
  if (end !== null) return clipTimeLimitMessage(end, fittedTimes);
  return {
    ...createClipFromSeconds({
      audioBuffer: buffer,
      start,
      offset,
      duration: fitted.seconds,
      // null (plain JavaScript, JSON) is not given: the factory's defaults apply.
      gain: loading.gain ?? undefined,
      name: loading.name,
      color: loading.color,
      fadeIn: loading.fadeIn ?? undefined,
      fadeOut: loading.fadeOut ?? undefined,
      waveformData: loading.waveformData,
      src: loading.src,
    }),
    id: loading.id,
  };
}

export function resolveLoadingClip(loading: LoadingClip, buffer: AudioBuffer): ResolvedLoadingClip {
  let converted: AudioClip | string | typeof NOTHING_LEFT;
  try {
    converted = convert(loading, buffer);
  } catch (error) {
    // The clip factory checks its input too; whatever it refuses is a reason.
    converted = error instanceof Error ? error.message : String(error);
  }
  if (converted === NOTHING_LEFT) {
    // Nothing of the audio is left after the offset (a take moved the clip to
    // its end and its audio ended under the take, or the app gave such an
    // offset): the clip is removed (maintainer, #859). A clip of unknown
    // length is not drawn, so a failed one would sit unseen on the track.
    warnOnce(loading, 'its offset is at or past the end of its audio; the clip is removed');
    return { removed: `${label(loading)}: its offset is at or past the end of its audio` };
  }
  return typeof converted === 'string'
    ? { unusable: `${label(loading)}: ${converted}` }
    : { clip: converted };
}

/** The clip after a loading one, and how many grid units after its start it was put. */
export interface NextClip {
  readonly id: ClipId;
  readonly gap: number;
}

/** Per arrived clip and the length it is cut to (in grid units): the same cut clip in every state. */
const cuts = new WeakMap<AudioClip, Map<number, AudioClip>>();

/**
 * A clip whose audio arrived, among the other clips of its track (#859: clips
 * do not overlap). The entry check and the edits keep every clip off a loading
 * clip's start and off the length it was known to have. What can run into a
 * clip is audio that is longer than that, or whose length was not known: it is
 * cut where the next clip starts, with one warning. `next.gap` is counted
 * where the two were put, so an overlap that a tempo change made since cuts
 * nothing, as it does not cut a loaded clip.
 */
export function fitArrivedClip(
  loading: LoadingClip,
  clip: AudioClip,
  next: NextClip | null
): AudioClip {
  const span = loadingClipSpan(loading);
  const known = span && span.end !== null ? clipTimeUnits(span.end) - clipTimeUnits(span.start) : 0;
  if (!next || clipDurationUnits(clip) <= Math.max(known, next.gap)) return clip;

  warnOnce(loading, `its audio ran into clip "${next.id}" and was cut where it starts`);
  const length = Math.max(known, next.gap);
  const byLength = cuts.get(clip) ?? new Map<number, AudioClip>();
  cuts.set(clip, byLength);
  const same = byLength.get(length);
  if (same) return same;
  // The start goes on the grid with the length, as an edit writes them: a
  // length in units after a start between two units can end a unit off.
  const cut: AudioClip = {
    ...clip,
    start: clipTimeSeconds(clipTimeUnits(clip.start)),
    duration: clipTimeSeconds(length),
  };
  byLength.set(length, cut);
  return cut;
}
