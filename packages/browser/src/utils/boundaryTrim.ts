import {
  MIN_CLIP_DURATION_SECONDS,
  clipDurationUnits,
  clipTimeSeconds,
  clipTimeUnits,
} from '@waveform-playlist/core';
import type { AudioClip } from '@waveform-playlist/core';
import { constrainBoundaryTrim } from '@waveform-playlist/engine';
import type { ClipSpan } from '@waveform-playlist/engine';

/**
 * Result of a boundary trim calculation — the new clip times, in seconds,
 * after dragging a left or right boundary by a given pixel delta.
 */
export interface BoundaryTrimResult {
  start: number;
  duration: number;
  offset: number;
}

export interface CalculateBoundaryTrimParams {
  /** The original clip state captured at drag start */
  originalClip: Pick<AudioClip, 'start' | 'duration' | 'offset'>;
  /** The current clip with full AudioClip shape (used for constraint calculation) */
  clip: AudioClip;
  /** Raw pixel delta from drag start (positive = rightward) */
  pixelDelta: number;
  /** Samples per pixel (zoom level), in samples at `sampleRate` */
  samplesPerPixel: number;
  /** The view's sample rate: a pixel is `samplesPerPixel / sampleRate` seconds */
  sampleRate: number;
  /** Which boundary is being dragged */
  boundary: 'left' | 'right';
  /** What the clip collides with on its track, sorted by start (`trackClipSpans`) */
  sortedClips: readonly ClipSpan[];
  /** Index of the clip being trimmed within sortedClips */
  sortedIndex: number;
}

/** The times of a clip whose `boundary` has moved by `delta` seconds, as the arrangement's `trimClip` stores them. */
export function trimmedTimes(
  original: Pick<AudioClip, 'start' | 'duration' | 'offset'>,
  boundary: 'left' | 'right',
  delta: number
): BoundaryTrimResult {
  const change = clipTimeUnits(delta);
  const start = clipTimeUnits(original.start);
  const duration = clipDurationUnits(original);
  return boundary === 'left'
    ? {
        start: clipTimeSeconds(start + change),
        duration: clipTimeSeconds(duration - change),
        offset: clipTimeSeconds(clipTimeUnits(original.offset) + change),
      }
    : {
        start: clipTimeSeconds(start),
        duration: clipTimeSeconds(duration + change),
        offset: original.offset,
      };
}

/**
 * Pure function that calculates new clip times after a boundary trim drag.
 *
 * Converts a pixel delta to whole samples of the view and from there to
 * seconds, constrains it via the engine's `constrainBoundaryTrim`, and applies
 * the constrained delta to the original clip snapshot.
 *
 * For left boundary: start and offset increase by the constrained delta,
 * duration decreases by the same amount.
 *
 * For right boundary: only duration changes (increases by the constrained delta).
 */
export function calculateBoundaryTrim({
  originalClip,
  clip,
  pixelDelta,
  samplesPerPixel,
  sampleRate,
  boundary,
  sortedClips,
  sortedIndex,
}: CalculateBoundaryTrimParams): BoundaryTrimResult {
  const delta = Math.floor(pixelDelta * samplesPerPixel) / sampleRate;

  // Build a temporary clip with original state for constraint calculation
  const tempClip: AudioClip = {
    ...clip,
    start: originalClip.start,
    offset: originalClip.offset,
    duration: originalClip.duration,
  };

  const constrainedDelta = constrainBoundaryTrim(
    tempClip,
    delta,
    boundary,
    sortedClips,
    sortedIndex,
    MIN_CLIP_DURATION_SECONDS
  );

  return trimmedTimes(originalClip, boundary, constrainedDelta);
}
