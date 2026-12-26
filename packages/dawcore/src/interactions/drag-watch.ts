/**
 * Whether a change to the arrangement made during a drag changed what is
 * dragged (#848 PR 3, P2). A drag writes nothing until its release (P1), so
 * any change while it is in progress came from elsewhere (an app's or an
 * agent's undo, reorder or removal). The drag is cancelled, like a
 * `pointercancel`, only when the change touched it: the dragged clip is gone
 * or no longer where the drag started from, or the dragged track is gone or
 * the order of the tracks changed. A mix change, another clip loading or an
 * edit elsewhere let the drag go on; its release applies to the arrangement
 * as it is then.
 */
import type { AudioClip, ClipId, TrackId } from '@waveform-playlist/core';
import { isLoadingClip } from '@waveform-playlist/core';
import type { Arrangement } from '@waveform-playlist/engine';
import { EVEN_SECONDS } from '../workers/tempoSteps';
import type { TempoEdge } from '../workers/tempoSteps';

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

/** True when the arrangement no longer holds the dragged clip where the drag started from. */
export function clipDragChanged(arrangement: Arrangement, drag: DraggedClip): boolean {
  const clip = arrangement
    .getTracks()
    .find((t) => t.id === drag.trackId)
    ?.clips.find((c) => c.id === drag.clipId);
  if (!clip || isLoadingClip(clip)) return true;
  return (
    clip.start !== drag.start || clip.duration !== drag.duration || clip.offset !== drag.offset
  );
}

/**
 * True when a tick under a clip is at another time than when its drag started:
 * the tempo changed there, so its box is another one. Not after a tempo change
 * past the clip's end, nor after one of the meter, which move nothing of it; nor
 * for the same tempo from another formula, which differs in the last digits.
 */
export function tempoChanged(
  edges: readonly TempoEdge[],
  secondsAt: (tick: number) => number
): boolean {
  return edges.some(({ tick, seconds }) => !(Math.abs(secondsAt(tick) - seconds) <= EVEN_SECONDS));
}

/** What the box of a clip is measured by. */
export interface ClipBoxHost {
  readonly scaleMode: 'temporal' | 'beats';
  readonly ticksPerPixel: number;
  readonly renderSamplesPerPixel: number;
  _ticksToSeconds(ticks: number): number;
  /** The times of the ticks under a clip in beats mode, from its start to its end
   *  and where the tempo can change between; none in time mode. */
  _tempoUnder(clip: Pick<AudioClip, 'start' | 'duration' | 'startTick'>): readonly TempoEdge[];
}

/** What a pixel of the timeline is now. */
const zoomOf = ({ scaleMode, ticksPerPixel, renderSamplesPerPixel }: ClipBoxHost): string =>
  `${scaleMode} ${scaleMode === 'beats' ? ticksPerPixel : renderSamplesPerPixel}`;

/** A question to ask later: is the clip's box another one now, by the zoom or by the tempo under it? */
export function watchClipBox(
  host: ClipBoxHost,
  clip: Pick<AudioClip, 'start' | 'duration' | 'startTick'>
): () => boolean {
  const zoom = zoomOf(host);
  const tempo = host._tempoUnder(clip);
  return () => zoomOf(host) !== zoom || tempoChanged(tempo, (tick) => host._ticksToSeconds(tick));
}

/** True when the dragged track is gone or the order of the tracks is not the one the drag started with. */
export function trackDragChanged(arrangement: Arrangement, drag: DraggedTrack): boolean {
  const ids = arrangement.getTracks().map((t) => t.id);
  if (!ids.includes(drag.trackId) || ids.length !== drag.order.length) return true;
  return ids.some((id, i) => id !== drag.order[i]);
}
