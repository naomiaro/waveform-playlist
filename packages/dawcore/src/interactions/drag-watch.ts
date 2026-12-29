/**
 * Whether a change to the arrangement made during a drag changed what is
 * dragged (#848 PR 3, P2). A drag writes nothing until its release (P1), so
 * any change while it is in progress came from elsewhere (an app's or an
 * agent's undo, reorder or removal). The drag is cancelled, like a
 * `pointercancel`, only when the change touched it: the dragged clip is not in
 * its place (engine's `isClipInPlace`, a held key's rule too), or the dragged
 * track is gone or the order of the tracks changed. A mix change, another clip loading or an
 * edit elsewhere let the drag go on; its release applies to the arrangement
 * as it is then.
 */
import type { ClipId, SongTempo, TimelineAxis, TrackClip, TrackId } from '@waveform-playlist/core';
import type { Arrangement } from '@waveform-playlist/engine';

/** A clip drag (past the threshold, or a finger's hold), with the clip's bounds when it started. */
export interface DraggedClip {
  trackId: TrackId;
  clipId: ClipId;
  /** Seconds. */
  start: number;
  duration: number;
  offset: number;
}

/** A track drag, with the order of the tracks when it started. */
export interface DraggedTrack {
  trackId: TrackId;
  order: readonly string[];
}

/** What a pixel of the timeline is measured by. */
export interface ZoomHost {
  readonly _axis: TimelineAxis;
}

/** What the box of a clip is measured by. */
export interface ClipBoxHost extends ZoomHost {
  _songTempo(): SongTempo;
}

/** The times a clip's box is drawn from. */
export type DrawnTimes = Pick<TrackClip, 'start' | 'duration'>;

/** How far a beat may be moved by the same tempo from another formula: a thousandth of a sample. */
const SAME_SECONDS = 2e-8;

/** What a pixel of the timeline is now. */
const zoomOf = ({ timebase, sampleRate, samplesPerPixel }: TimelineAxis): string =>
  `${timebase} ${samplesPerPixel / sampleRate}`;

/** A question to ask later: is a pixel of the timeline another stretch of it now? */
export function watchZoom(host: ZoomHost): () => boolean {
  const zoom = zoomOf(host._axis);
  return () => zoomOf(host._axis) !== zoom;
}

/** Where the tempo can change under a clip: its ends, and those of its stretches. */
function timesUnder(axis: TimelineAxis, clip: DrawnTimes): number[] {
  const segments = axis.clipSegments(clip) ?? [];
  const { start, duration } = clip;
  return [start, ...segments.map(({ end }) => start + end), start + duration];
}

/**
 * A question to ask later: is the clip's box another one now, by the zoom, or on
 * even bars by the tempo under it? Not after a tempo change past the clip's end, nor
 * after one of the time signature, which move nothing of it.
 */
export function watchClipBox(host: ClipBoxHost, clip: DrawnTimes): () => boolean {
  const axis = host._axis;
  const isZoomed = watchZoom(host);
  if (axis.timebase !== 'beats') return isZoomed;
  const { secondsToBeat } = host._songTempo();
  const isMoved = (seconds: number) =>
    !(Math.abs(host._songTempo().beatToSeconds(secondsToBeat(seconds)) - seconds) <= SAME_SECONDS);
  return () => {
    const now = host._axis;
    if (now === axis) return false;
    // Between two of these times neither tempo changes: the same at them is the same between.
    return isZoomed() || [axis, now].some((on) => timesUnder(on, clip).some(isMoved));
  };
}

/** True when the dragged track is gone or the order of the tracks is not the one the drag started with. */
export function trackDragChanged(arrangement: Arrangement, drag: DraggedTrack): boolean {
  const ids = arrangement.getTracks().map((t) => t.id);
  if (!ids.includes(drag.trackId) || ids.length !== drag.order.length) return true;
  return ids.some((id, i) => id !== drag.order[i]);
}
