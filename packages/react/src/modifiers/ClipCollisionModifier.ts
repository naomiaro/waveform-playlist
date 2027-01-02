import {
  Modifier,
  configurator,
  type DragDropManager,
  type DragOperation,
} from '@dnd-kit/abstract';
import { constrainClipDrag, songTempoOf, trackClipSpans } from '@waveform-playlist/engine';
import type { Arrangement } from '@waveform-playlist/engine';
import { BEAT_UNITS_PER_QUARTER, isLoadingClip, secondsMoved } from '@waveform-playlist/core';
import type { TimelineAxis, TrackClip, ClipId, TrackId } from '@waveform-playlist/core';
import { screenTransform, timelineWay } from '../ui/utils/dragOnTimeline';
import { trackOfDragData } from '../utils/clipDragData';

/**
 * How far past its neighbour a held clip is put, in pixels: nothing on the screen, and
 * several times what a place on even bars is off, which is up to a unit of the beat grid.
 */
const pastNeighbour = (axis: TimelineAxis): number =>
  Math.max(0.01, (4 * axis.pixelAtBeat(1)) / BEAT_UNITS_PER_QUARTER);

interface ClipCollisionOptions {
  /**
   * The provider's arrangement (`useArrangement()`). Its tracks and its tempo are
   * read at every move, so that the clip stops where `moveClip` will put it: a
   * clip still loading is a neighbour (#859), and a MIDI clip keeps its beats.
   */
  arrangement: Pick<Arrangement, 'getTracks' | 'musicalTime'>;
  /** Where the clips are drawn: what `useTimelineAxis()` returns. */
  axis: TimelineAxis;
}

/**
 * Modifier that constrains clip drag movement to prevent overlaps.
 *
 * For clip move operations: constrains horizontal transform to valid positions
 * using the engine's collision detection. A scroll during the drag counts: the clip is
 * judged where it is on the timeline, and stays in its row.
 *
 * For boundary trim operations: returns zero transform because the trim is
 * shown by the trim preview, which draws the clip at its previewed geometry,
 * not by a CSS translate.
 */
export class ClipCollisionModifier extends Modifier<
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  DragDropManager<any, any>,
  ClipCollisionOptions
> {
  private warnedMissing = false;

  apply(operation: DragOperation): { x: number; y: number } {
    const { transform, source } = operation;

    if (!source?.data || !this.options) return transform;

    // `clipIndex` is a position in the drawn row, not in `track.clips`: the clip
    // is found by its id, on the track the data names (`trackOfDragData`).
    const data = source.data as {
      boundary?: 'left' | 'right';
      trackId?: TrackId;
      trackIndex?: number;
      clipId: ClipId;
    };
    const { boundary, clipId } = data;

    // Boundary trims: zero transform (the trim preview draws the clip)
    if (boundary) return { x: 0, y: 0 };

    const { arrangement, axis } = this.options;
    // No axis, no seconds per pixel; no arrangement, no neighbours: leave the drag alone (the arrangement
    // constrains the move itself on release) and say so once.
    if (!arrangement || typeof axis?.pixelAtSeconds !== 'function') {
      if (!this.warnedMissing) {
        this.warnedMissing = true;
        console.warn(
          '[waveform-playlist] ClipCollisionModifier needs an `arrangement` option ' +
            '(useArrangement()) and an `axis` option (useTimelineAxis()): clip times are seconds, and the axis ' +
            'says where they are drawn. The drag is not constrained while one is missing.'
        );
      }
      return transform;
    }
    const track = trackOfDragData(arrangement.getTracks(), data);
    if (!track) return transform;

    const clip = track.clips.find((c): c is TrackClip => c.id === clipId && !isLoadingClip(c));
    if (!clip) return transform;

    // Convert pixel delta to seconds, constrain as moveClip will (loading
    // clips are neighbours too), convert back
    const way = timelineWay(operation);
    const isEven = axis.timebase === 'seconds';
    // On even bars a hair farther than asked: a neighbour right there holds the clip too.
    const past = isEven ? 0 : Math.sign(way) * pastNeighbour(axis);
    const askedX = way + past;
    const sortedClips = trackClipSpans(track.clips);
    const constrainedDelta = constrainClipDrag(
      clip,
      secondsMoved(axis, clip.start, askedX),
      sortedClips,
      sortedClips.indexOf(clip),
      songTempoOf(arrangement)
    );

    if (isEven) return screenTransform(operation, axis.pixelAtSeconds(constrainedDelta));
    const x = axis.pixelAtSeconds(clip.start + constrainedDelta) - axis.pixelAtSeconds(clip.start);
    // A pixel of even bars is not exact. A clip that goes where it is asked to keeps the
    // pixel it was given (a snapped one is on its line); one that is held goes a hair past
    // what holds it, where the drop stops it, never short of it.
    const isHeld = Math.abs(askedX - x) > Math.abs(past) / 2;
    return screenTransform(operation, isHeld ? x + past : way);
  }

  static configure = configurator(ClipCollisionModifier);
}
