import { useRef, useState } from 'react';
import { createValueSource, isMidiClip } from '@waveform-playlist/core';
import type {
  ClipTrack,
  TrackClip,
  ValueSourceHandle,
  ClipId,
  TrackId,
} from '@waveform-playlist/core';
import type { ClipTimes } from '@waveform-playlist/engine';
import { clipPeaksFor, type DerivePeaksOptions, type PeaksCache } from '../utils/derivePeaks';
import type { ClipPeaks } from '../WebAudioProvider';

/**
 * A trim in progress (#812), or the move of a MIDI clip or of a clip under a key:
 * where the clip would be if it were released now. View-only: the tracks are not
 * changed until the release, which commits the same times through one
 * `arrangement.trimClip` or `moveClip` call.
 */
export interface TrimPreview extends ClipTimes {
  trackId: TrackId;
  clipId: ClipId;
}

/** The one place a trim drag in progress is kept: written by the drag handlers. */
export type TrimPreviewHandle = ValueSourceHandle<TrimPreview | null>;

/**
 * The drawing record of the clip a preview names, with the previewed
 * geometry. A stable object: reading it never re-renders; `peaksFor` reads the
 * provider's latest tracks when it is called. The zoom and what else the peaks
 * are cut for come from the caller's render (`PeaksOptionsContext`).
 */
export interface TrimPreviewPeaksValue {
  /** `null` when no track or clip has the preview's ids. */
  peaksFor: (preview: TrimPreview, options: DerivePeaksOptions) => ClipPeaks | null;
}

/** What `peaksFor` finds the previewed clip in: the provider's, as of its last render. */
export interface TrimPreviewInputs {
  /** The loaded tracks (no loading clip: a placeholder is never trimmed). */
  tracks: readonly ClipTrack[];
  /** The last pass of `derivePeaks`, so an unchanged geometry reuses its record. */
  peaksCacheRef: React.RefObject<PeaksCache>;
}

/** `clip` at the previewed times. A MIDI clip is drawn from its ticks. */
function clipAt(clip: TrackClip, times: ClipTimes): TrackClip {
  const { start, duration, offset } = times;
  if (!isMidiClip(clip)) return { ...clip, start, duration, offset };
  const { startTick, durationTicks, offsetTicks } = times;
  return { ...clip, start, duration, offset, startTick, durationTicks, offsetTicks };
}

/** The previewed clip's record, by the same per-clip step as every other clip. */
export function previewedClipPeaks(
  preview: TrimPreview,
  options: DerivePeaksOptions,
  { tracks, peaksCacheRef }: TrimPreviewInputs
): ClipPeaks | null {
  const track = tracks.find((t) => t.id === preview.trackId);
  const clip = track?.clips.find((c) => c.id === preview.clipId);
  if (!track || !clip) return null;
  const previous = peaksCacheRef.current.clips.get(clip.id);
  return clipPeaksFor(clipAt(clip, preview), track.name, options, previous).clipPeaks;
}

export interface TrimPreviewState {
  trimPreview: TrimPreviewHandle;
  trimPreviewPeaks: TrimPreviewPeaksValue;
}

/**
 * The trim preview of `WebAudioProvider`: the source, made once, and
 * the stable function that draws a previewed clip. Both are put in internal
 * contexts (`TrimPreviewContext`, `TrimPreviewPeaksContext`), read by
 * `useClipDragHandlers`, the clip view and the root.
 */
export function useTrimPreview(inputs: TrimPreviewInputs): TrimPreviewState {
  const [trimPreview] = useState<TrimPreviewHandle>(() =>
    createValueSource<TrimPreview | null>(null)
  );
  // The latest inputs, read when the dragged clip's view asks; a projection
  // of the provider's own values, never written back. Written during render: the
  // view asks in the render that has new tracks, before any effect. A render that
  // does not commit (a zoom is a transition) leaves nothing wrong here: it has the
  // arrangement's current tracks too, and a cache entry is reused only where its
  // inputs match.
  const inputsRef = useRef(inputs);
  inputsRef.current = inputs;
  const [trimPreviewPeaks] = useState<TrimPreviewPeaksValue>(() => ({
    peaksFor: (preview, options) => previewedClipPeaks(preview, options, inputsRef.current),
  }));
  return { trimPreview, trimPreviewPeaks };
}
