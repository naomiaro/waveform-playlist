import { MIN_CLIP_DURATION_SECONDS, isMidiClip, secondsMoved } from '@waveform-playlist/core';
import type { SongTempo, TimelineAxis, TrackClip } from '@waveform-playlist/core';
import { constrainBoundaryTrim, timesAfterTrim } from '@waveform-playlist/engine';
import type { ClipSpan, ClipTimes } from '@waveform-playlist/engine';

export interface CalculateBoundaryTrimParams {
  /** The original clip state captured at drag start */
  originalClip: TrackClip;
  /** The clip as it is now: its audio can have arrived since */
  clip: TrackClip;
  /** Raw pixel delta from drag start (positive = rightward) */
  pixelDelta: number;
  /** Where the clip is drawn */
  axis: TimelineAxis;
  /** Which boundary is being dragged */
  boundary: 'left' | 'right';
  /** What the clip collides with on its track, sorted by start (`trackClipSpans`) */
  sortedClips: readonly ClipSpan[];
  /** Index of the clip being trimmed within sortedClips */
  sortedIndex: number;
  /** The tempo of the arrangement (`songTempoOf`): a MIDI clip is trimmed in beats */
  tempo: SongTempo;
}

/** The clip as it is now, with the times it had at the start of the drag. */
function atDragStart(original: TrackClip, clip: TrackClip): TrackClip {
  if (isMidiClip(clip) || isMidiClip(original)) return original;
  const { start, duration, offset } = original;
  return { ...clip, start, duration, offset };
}

/**
 * Pure function that calculates new clip times after a boundary trim drag.
 *
 * Converts a pixel delta to seconds (whole samples of the view, where time is
 * even), constrains it via the engine's `constrainBoundaryTrim`, and applies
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
  axis,
  boundary,
  sortedClips,
  sortedIndex,
  tempo,
}: CalculateBoundaryTrimParams): ClipTimes {
  const trimmed = atDragStart(originalClip, clip);
  const edge = boundary === 'left' ? trimmed.start : trimmed.start + trimmed.duration;
  const delta =
    axis.timebase === 'seconds'
      ? Math.floor(pixelDelta * axis.samplesPerPixel) / axis.sampleRate
      : secondsMoved(axis, edge, pixelDelta);

  const constrainedDelta = constrainBoundaryTrim(
    trimmed,
    delta,
    boundary,
    sortedClips,
    sortedIndex,
    MIN_CLIP_DURATION_SECONDS,
    tempo
  );

  return timesAfterTrim(trimmed, boundary, constrainedDelta, tempo);
}
