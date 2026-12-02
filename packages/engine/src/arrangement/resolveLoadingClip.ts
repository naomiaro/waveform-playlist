/**
 * A loading clip and its decoded audio become an `AudioClip`.
 *
 * Times in seconds become integer samples at the BUFFER's rate; the clip
 * keeps its id and its display fields. A duration that runs past the end of
 * the audio is cut to it, with one warning per loading-clip object. A clip
 * that cannot be made (its numbers are not usable) is not left out: the
 * caller gets the reason and keeps the loading clip. One with nothing of its
 * audio left after its offset is `removed` (maintainer, #859): the
 * arrangement takes it out of every state. Never throws.
 */

import { createClip, durationSamplesFromSeconds } from '@waveform-playlist/core';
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

/** The clip's duration in samples against a source of `total` samples, or what is wrong. */
function fitDuration(
  loading: LoadingClip,
  offsetSamples: number,
  total: number,
  rate: number
): { samples: number } | { problem: string } | typeof NOTHING_LEFT {
  if (!(offsetSamples < total)) return NOTHING_LEFT;
  const rest = total - offsetSamples;
  const duration = givenDuration(loading);
  // The rounded end minus the rounded start, as the span the entry check saw
  // (#859): clips that touch in seconds touch in samples.
  const wanted =
    duration === undefined ? rest : durationSamplesFromSeconds(loading.start ?? 0, duration, rate);
  if (!(wanted >= 1)) return { problem: 'duration is shorter than one sample' };
  if (wanted > rest + 1) {
    warnOnce(loading, 'duration runs past the end of the audio and was cut to it');
  }
  return { samples: Math.min(wanted, rest) };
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
  const offsetSamples = Math.round((loading.offset ?? 0) * rate);
  const startSample = Math.round((loading.start ?? 0) * rate);
  if (!Number.isSafeInteger(offsetSamples) || !Number.isSafeInteger(startSample)) {
    return 'start or offset is too large';
  }
  const fitted = fitDuration(loading, offsetSamples, buffer.length, rate);
  if (fitted === NOTHING_LEFT) return NOTHING_LEFT;
  if ('problem' in fitted) return fitted.problem;
  return {
    ...createClip({
      audioBuffer: buffer,
      startSample,
      offsetSamples,
      durationSamples: fitted.samples,
      // null (plain JavaScript, JSON) is not given: createClip's defaults apply.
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

/** Per arrived clip and the sample it is cut at: the same cut clip in every state. */
const cuts = new WeakMap<AudioClip, Map<number, AudioClip>>();

/**
 * A clip whose audio arrived, fitted among the other clips of its track
 * (#859: clips do not overlap). `others` is what the rest of the track holds,
 * in time order (`trackClipSpans`). The entry check and the edits keep every
 * clip off a loading clip's start, so only its end can run into a clip: a
 * clip whose length was not known (or whose audio is longer than its peaks
 * said) is cut where the next clip starts, with one warning. A start that
 * another clip covers (at the decoding rate: two starts less than a sample
 * apart, or a clip at another sample rate) leaves nothing,
 * and the clip is not usable.
 */
export function fitArrivedClip(
  loading: LoadingClip,
  clip: AudioClip,
  others: readonly ClipSpan[]
): ResolvedLoadingClip {
  const start = clip.startSample;
  const end = start + clip.durationSamples;
  const covering = others.find(
    (o) => o.startSample <= start && o.startSample + o.durationSamples > start
  );
  if (covering) {
    return { unusable: `${label(loading)}: its start lies inside clip "${covering.id}"` };
  }
  const next = others.find((o) => o.startSample > start);
  if (!next || next.startSample >= end) return { clip };

  warnOnce(loading, `its audio ran into clip "${next.id}" and was cut where it starts`);
  const byEnd = cuts.get(clip) ?? new Map<number, AudioClip>();
  cuts.set(clip, byEnd);
  const known = byEnd.get(next.startSample);
  if (known) return { clip: known };
  const cut: AudioClip = { ...clip, durationSamples: next.startSample - start };
  byEnd.set(next.startSample, cut);
  return { clip: cut };
}
