/**
 * Clip Operations
 *
 * Pure functions for constraining clip movement, boundary trimming,
 * and splitting clips on a timeline. All positions are in samples (integers).
 */

import type { AudioClip, LoadingClip } from '@waveform-playlist/core';
import { createClip, isLoadingClip, loadingClipSpan } from '@waveform-playlist/core';

/** What a move or a trim collides with: a clip's place on the timeline, in samples. */
export interface ClipSpan {
  readonly id: string;
  readonly startSample: number;
  readonly durationSamples: number;
}

const spansMemo = new WeakMap<
  readonly (AudioClip | LoadingClip)[],
  { sampleRate: number; spans: ClipSpan[] }
>();

/**
 * A track's clips as a move or a trim sees them, in timeline order (#859).
 * A loaded clip is itself (so `indexOf(clip)` finds it). A loading clip is
 * its `loadingClipSpan` at `sampleRate` (the rate of the edited clip, which
 * is the rate its audio will be decoded at); when only its start is known it
 * holds that one sample, so no edit covers the start, and the arrangement
 * cuts the clip where the next one starts when its audio arrives (also one
 * whose duration, offset or peaks leave no usable length). A loading clip
 * whose start is not usable is left out. The result is the same
 * array for the same clips array and rate; do not mutate it.
 */
export function trackClipSpans(
  clips: readonly (AudioClip | LoadingClip)[],
  sampleRate: number
): ClipSpan[] {
  const memo = spansMemo.get(clips);
  if (memo && memo.sampleRate === sampleRate) return memo.spans;
  const spans: ClipSpan[] = [];
  for (const clip of clips) {
    if (!isLoadingClip(clip)) {
      spans.push(clip);
      continue;
    }
    const span = loadingClipSpan(clip, sampleRate);
    if (!span) continue;
    const durationSamples = span.endSample === null ? 1 : span.endSample - span.startSample;
    spans.push({ id: clip.id, startSample: span.startSample, durationSamples });
  }
  spans.sort((a, b) => a.startSample - b.startSample);
  spansMemo.set(clips, { sampleRate, spans });
  return spans;
}

/**
 * `delta` within [lower, upper], each bound widened to include 0 (#859): a
 * bound only stops a change TOWARDS it and never forces one away from where
 * the clip is. On valid clips the bounds already hold 0 and this is the plain
 * clamp; on clips that overlap, start before 0 or are shorter than the
 * minimum, a delta of 0 changes nothing and an edit can reduce what is wrong
 * but not add to it.
 */
function clampKeepingZero(delta: number, lower: number, upper: number): number {
  const clamped = Math.min(Math.max(delta, Math.min(lower, 0)), Math.max(upper, 0));
  // -0 (a bound of -offsetSamples with offset 0) reads as 0.
  return clamped === 0 ? 0 : clamped;
}

/**
 * Constrain clip movement delta to prevent overlaps with adjacent clips
 * and going before sample 0. A clip that already overlaps a neighbour or
 * starts before 0 can move away from it, not further in.
 *
 * @param clip - The clip being dragged
 * @param deltaSamples - Requested movement in samples (negative = left, positive = right)
 * @param sortedClips - Everything on the track it collides with, sorted by startSample
 *   (`trackClipSpans`: loaded clips and the spans of loading ones)
 * @param clipIndex - Index of the dragged clip in sortedClips
 * @returns Constrained delta that prevents overlaps
 */
export function constrainClipDrag(
  clip: AudioClip,
  deltaSamples: number,
  sortedClips: readonly ClipSpan[],
  clipIndex: number
): number {
  // Cannot go before sample 0
  let lower = -clip.startSample;
  let upper = Number.POSITIVE_INFINITY;

  // Cannot overlap previous clip: clip.startSample + delta >= prevClipEnd
  if (clipIndex > 0) {
    const prevClip = sortedClips[clipIndex - 1];
    lower = Math.max(lower, prevClip.startSample + prevClip.durationSamples - clip.startSample);
  }

  // Cannot overlap next clip: clip end + delta <= nextClip.startSample
  if (clipIndex < sortedClips.length - 1) {
    const nextClip = sortedClips[clipIndex + 1];
    upper = Math.min(upper, nextClip.startSample - (clip.startSample + clip.durationSamples));
  }

  return clampKeepingZero(deltaSamples, lower, upper);
}

/**
 * Constrain boundary trim delta for left or right edge of a clip.
 *
 * LEFT boundary: delta moves the left edge (positive = shrink, negative = expand)
 * - startSample += delta, offsetSamples += delta, durationSamples -= delta
 *
 * RIGHT boundary: delta applied to durationSamples (positive = expand, negative = shrink)
 * - durationSamples += delta
 *
 * A bound the clip already breaks (an edge inside a neighbour, a clip shorter
 * than the minimum) stops the edge where it is: a delta of 0 changes nothing.
 *
 * @param clip - The clip being trimmed
 * @param deltaSamples - Requested trim delta in samples
 * @param boundary - Which edge is being trimmed: 'left' or 'right'
 * @param sortedClips - Everything on the track it collides with, sorted by startSample
 *   (`trackClipSpans`)
 * @param clipIndex - Index of the trimmed clip in sortedClips
 * @param minDurationSamples - Minimum allowed clip duration in samples
 * @returns Constrained delta
 */
export function constrainBoundaryTrim(
  clip: AudioClip,
  deltaSamples: number,
  boundary: 'left' | 'right',
  sortedClips: readonly ClipSpan[],
  clipIndex: number,
  minDurationSamples: number
): number {
  if (boundary === 'left') {
    // startSample + delta >= 0, and offsetSamples + delta >= 0
    let lower = Math.max(-clip.startSample, -clip.offsetSamples);
    // Cannot overlap previous clip: startSample + delta >= prevClipEnd
    if (clipIndex > 0) {
      const prevClip = sortedClips[clipIndex - 1];
      lower = Math.max(lower, prevClip.startSample + prevClip.durationSamples - clip.startSample);
    }
    // durationSamples - delta >= minDurationSamples
    const upper = clip.durationSamples - minDurationSamples;
    return clampKeepingZero(deltaSamples, lower, upper);
  }

  // RIGHT boundary: durationSamples + delta >= minDurationSamples
  const lower = minDurationSamples - clip.durationSamples;
  // offsetSamples + (durationSamples + delta) <= sourceDurationSamples
  let upper = clip.sourceDurationSamples - clip.offsetSamples - clip.durationSamples;
  // startSample + (durationSamples + delta) <= nextClip.startSample
  if (clipIndex < sortedClips.length - 1) {
    const nextClip = sortedClips[clipIndex + 1];
    upper = Math.min(upper, nextClip.startSample - clip.startSample - clip.durationSamples);
  }
  return clampKeepingZero(deltaSamples, lower, upper);
}

/**
 * Snap a split sample position to the nearest pixel boundary.
 *
 * @param splitSample - The sample position to snap
 * @param samplesPerPixel - Current zoom level (samples per pixel)
 * @returns Snapped sample position
 */
export function calculateSplitPoint(splitSample: number, samplesPerPixel: number): number {
  return Math.floor(splitSample / samplesPerPixel) * samplesPerPixel;
}

/**
 * Split a clip into two clips at the given sample position.
 *
 * The left clip retains the original fadeIn; the right clip retains the original fadeOut.
 * Both clips share the same waveformData reference and the same `src`.
 * A MIDI clip's halves both keep its whole `midiNotes` list (the same array),
 * `midiChannel` and `midiProgram` (#838): like an audio clip's buffer, the notes
 * are the source and each half is a window on them (`offsetSamples` and
 * `durationSamples`), the notes the Tone MIDI tracks play and the piano roll
 * draws. A note that crosses the split is released by the left half at the
 * split (a SoundFont sample that does not loop rings on) and struck again
 * there by the right half.
 * The left clip keeps the original's `id`; the right clip gets a new one.
 * If the clip has a name, suffixes " (1)" and " (2)" are appended.
 *
 * @param clip - The clip to split
 * @param splitSample - The timeline sample position where the split occurs
 * @returns Object with `left` and `right` AudioClip
 */
export function splitClip(
  clip: AudioClip,
  splitSample: number
): { left: AudioClip; right: AudioClip } {
  const leftDuration = splitSample - clip.startSample;
  const rightDuration = clip.durationSamples - leftDuration;

  const midi = {
    midiNotes: clip.midiNotes,
    midiChannel: clip.midiChannel,
    midiProgram: clip.midiProgram,
  };

  const leftName = clip.name ? `${clip.name} (1)` : undefined;
  const rightName = clip.name ? `${clip.name} (2)` : undefined;

  // The left half keeps the clip's id (#848): whatever names the clip (an
  // element, a selection) follows it; the right half is the new clip.
  const left: AudioClip = {
    ...createClip({
      startSample: clip.startSample,
      durationSamples: leftDuration,
      offsetSamples: clip.offsetSamples,
      sampleRate: clip.sampleRate,
      sourceDurationSamples: clip.sourceDurationSamples,
      gain: clip.gain,
      name: leftName,
      color: clip.color,
      fadeIn: clip.fadeIn,
      audioBuffer: clip.audioBuffer,
      waveformData: clip.waveformData,
      src: clip.src,
      ...midi,
    }),
    id: clip.id,
  };

  const right = createClip({
    startSample: splitSample,
    durationSamples: rightDuration,
    offsetSamples: clip.offsetSamples + leftDuration,
    sampleRate: clip.sampleRate,
    sourceDurationSamples: clip.sourceDurationSamples,
    gain: clip.gain,
    name: rightName,
    color: clip.color,
    fadeOut: clip.fadeOut,
    audioBuffer: clip.audioBuffer,
    waveformData: clip.waveformData,
    src: clip.src,
    ...midi,
  });

  return { left, right };
}

/**
 * Check whether a clip can be split at the given sample position.
 *
 * The split point must be strictly inside the clip (not at start or end),
 * and both resulting clips must meet the minimum duration requirement.
 *
 * @param clip - The clip to check
 * @param sample - The timeline sample position to test
 * @param minDurationSamples - Minimum allowed clip duration in samples
 * @returns true if the split is valid
 */
export function canSplitAt(clip: AudioClip, sample: number, minDurationSamples: number): boolean {
  const clipEnd = clip.startSample + clip.durationSamples;

  // Must be strictly within clip bounds
  if (sample <= clip.startSample || sample >= clipEnd) {
    return false;
  }

  // Both resulting clips must meet minimum duration
  const leftDuration = sample - clip.startSample;
  const rightDuration = clipEnd - sample;

  return leftDuration >= minDurationSamples && rightDuration >= minDurationSamples;
}
