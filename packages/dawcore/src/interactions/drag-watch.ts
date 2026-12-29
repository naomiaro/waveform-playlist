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
import { isMovedOnAxis, isSameZoom } from '@waveform-playlist/core';
import type { ClipId, TimelineAxis, TrackClip, TrackId } from '@waveform-playlist/core';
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

/** The times a clip's box is drawn from. */
export type DrawnTimes = Pick<TrackClip, 'start' | 'duration'>;

/** A question to ask later: is a pixel of the timeline another stretch of it now? */
export function watchZoom(host: ZoomHost): () => boolean {
  const axis = host._axis;
  return () => !isSameZoom(axis, host._axis);
}

/** A question to ask later: is the clip's box another one now (core's `isMovedOnAxis`)? */
export function watchClipBox(host: ZoomHost, clip: DrawnTimes): () => boolean {
  const axis = host._axis;
  return () => isMovedOnAxis(clip, axis, host._axis);
}

/** True when the dragged track is gone or the order of the tracks is not the one the drag started with. */
export function trackDragChanged(arrangement: Arrangement, drag: DraggedTrack): boolean {
  const ids = arrangement.getTracks().map((t) => t.id);
  if (!ids.includes(drag.trackId) || ids.length !== drag.order.length) return true;
  return ids.some((id, i) => id !== drag.order[i]);
}
