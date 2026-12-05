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
  clipEndUnits,
  clipSourceSamples,
  clipTimeLimitMessage,
  clipTimeOverLimit,
  clipTimeSeconds,
  clipTimeUnits,
  createClipFromSeconds,
} from '@waveform-playlist/core';
import type { AudioClip, LoadingClip } from '@waveform-playlist/core';
import type { ClipSpan } from '../operations/clipOperations';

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

/** What is wrong with a fade; undefined or null is no fade. */
function fadeProblem(fade: unknown, name: 'fadeIn' | 'fadeOut'): string | null {
  if (fade == null) return null;
  if (typeof fade !== 'object') {
    return `${name} must be an object with a finite duration >= 0, got ${String(fade)}`;
  }
  const duration = (fade as { duration?: unknown }).duration;
  if (typeof duration !== 'number' || !isNonNegative(duration)) {
    return `${name}.duration must be a finite number >= 0, got ${String(duration)}`;
  }
  return null;
}

/** What is wrong with the loading clip's own numbers, or null. */
function fieldProblem(loading: LoadingClip): string | null {
  if (!isNonNegative(loading.start ?? 0)) {
    return `start must be a finite number of seconds >= 0, got ${String(loading.start)}`;
  }
  if (!isNonNegative(loading.offset ?? 0)) {
    return `offset must be a finite number of seconds >= 0, got ${String(loading.offset)}`;
  }
  const duration = givenDuration(loading);
  if (duration !== undefined && !(Number.isFinite(duration) && duration > 0)) {
    return `duration must be a positive, finite number of seconds, got ${String(duration)}`;
  }
  if (loading.gain != null && !isNonNegative(loading.gain)) {
    return `gain must be a finite number >= 0, got ${String(loading.gain)}`;
  }
  const fadeInErr = fadeProblem(loading.fadeIn, 'fadeIn');
  if (fadeInErr) return fadeInErr;
  const fadeOutErr = fadeProblem(loading.fadeOut, 'fadeOut');
  if (fadeOutErr) return fadeOutErr;
  return null;
}

/**
 * The clip's duration in seconds against a source `source` seconds long, or
 * what is wrong. Compared on the clip-time grid, the end in the source
 * counted from the parts (`clipSourceEndUnits`): the length is the clip's on
 * the grid, from its start's unit to its end's. `rate` is the buffer's.
 */
function fitDuration(
  loading: LoadingClip,
  start: number,
  offset: number,
  source: number,
  rate: number
): { seconds: number } | { problem: string } | typeof NOTHING_LEFT {
  const offsetUnits = clipTimeUnits(offset);
  const total = clipTimeUnits(source);
  if (!(offsetUnits < total)) return NOTHING_LEFT;
  const rest = total - offsetUnits;
  const duration = givenDuration(loading);
  if (duration === undefined) return { seconds: clipTimeSeconds(rest) };
  if (clipSourceSamples({ start, offset: 0, duration }, rate).durationSamples < 1) {
    return { problem: 'duration is shorter than one sample' };
  }
  const wanted = clipDurationUnits({ start, duration });
  // More than one sample of the buffer past its end.
  if (wanted > rest + CLIP_TIME_UNITS_PER_SECOND / rate) {
    warnOnce(loading, 'duration runs past the end of the audio and was cut to it');
  }
  return { seconds: wanted > rest ? clipTimeSeconds(rest) : duration };
}

function convert(
  loading: LoadingClip,
  buffer: AudioBuffer
): AudioClip | string | typeof NOTHING_LEFT {
  const rate = buffer?.sampleRate;
  if (!(Number.isFinite(rate) && rate > 0 && buffer.length >= 1)) {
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

/** Per arrived clip and the time it is cut at (in grid units): the same cut clip in every state. */
const cuts = new WeakMap<AudioClip, Map<number, AudioClip>>();

/**
 * A clip whose audio arrived, fitted among the other clips of its track
 * (#859: clips do not overlap). `others` is what the rest of the track holds,
 * in time order (`trackClipSpans`). The entry check and the edits keep every
 * clip off a loading clip's start, so only its end can run into a clip: a
 * clip whose length was not known (or whose audio is longer than its peaks
 * said) is cut where the next clip starts, with one warning. A start that
 * another clip covers (two clips of unknown length at one start) leaves
 * nothing, and the clip is not usable.
 */
export function fitArrivedClip(
  loading: LoadingClip,
  clip: AudioClip,
  others: readonly ClipSpan[]
): ResolvedLoadingClip {
  const start = clipTimeUnits(clip.start);
  const end = clipEndUnits(clip);
  const covering = others.find((o) => clipTimeUnits(o.start) <= start && clipEndUnits(o) > start);
  if (covering) {
    return { unusable: `${label(loading)}: its start lies inside clip "${covering.id}"` };
  }
  const next = others.find((o) => clipTimeUnits(o.start) > start);
  if (!next) return { clip };
  const nextStart = clipTimeUnits(next.start);
  if (nextStart >= end) return { clip };

  warnOnce(loading, `its audio ran into clip "${next.id}" and was cut where it starts`);
  const byEnd = cuts.get(clip) ?? new Map<number, AudioClip>();
  cuts.set(clip, byEnd);
  const known = byEnd.get(nextStart);
  if (known) return { clip: known };
  // The start goes on the grid with the length, as an edit writes them: a
  // length in units after a start between two units can end a unit off.
  const cut: AudioClip = {
    ...clip,
    start: clipTimeSeconds(start),
    duration: clipTimeSeconds(nextStart - start),
  };
  byEnd.set(nextStart, cut);
  return { clip: cut };
}
