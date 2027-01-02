import {
  Modifier,
  configurator,
  type DragDropManager,
  type DragOperation,
} from '@dnd-kit/abstract';
import type { TimelineAxis } from '@waveform-playlist/core';
import { screenTransform, timelineWay } from '../ui/utils/dragOnTimeline';
import { pixelsMoved, samplesMoved } from '../utils/axisSamples';

export interface SnapToGridOptions {
  /**
   * Snaps an absolute timeline position, in samples of the view, to the grid
   * and returns the snapped position. `useSnapFunction(value)` returns the
   * library's snap for a snap value; an app can pass any function of that
   * shape (core's `snapSampleToStep` and `snapSampleToBeats` help compose one). The modifier reads it on every
   * move: an app that builds its own keeps the function's identity (`useMemo`
   * or `useCallback`), so the modifiers array it hands to the drag provider is
   * not rebuilt on every render.
   */
  snap: (samplePosition: number) => number;
  /** Where the clips are drawn: what `useTimelineAxis()` returns. */
  axis: TimelineAxis;
}

/**
 * dnd-kit modifier that quantizes clip drag movement to a grid, by the `snap`
 * function it is given. A scroll during the drag counts: what is snapped is where the
 * clip is on the timeline.
 *
 * Designed to compose with ClipCollisionModifier — snap first,
 * then collision constrains the snapped position.
 */
export class SnapToGridModifier extends Modifier<
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  DragDropManager<any, any>,
  SnapToGridOptions
> {
  private warnedMissing = false;

  apply(operation: DragOperation): { x: number; y: number } {
    const { transform, source } = operation;

    if (!this.options || !source?.data) return transform;

    // Don't snap boundary trims — snapping for trims is handled in the drag handler
    const { boundary, startSample } = source.data as {
      boundary?: 'left' | 'right';
      startSample?: number;
    };
    if (boundary) return transform;

    // A pointer at its press moves nothing: a clip that is off the grid and is
    // only held (a finger's hold starts the drag with no move) stays there.
    const way = timelineWay(operation);
    if (way === 0) return screenTransform(operation, 0);

    const { snap, axis } = this.options;
    // As ClipCollisionModifier: the drag is left alone, and it is said once.
    if (typeof axis?.pixelAtSeconds !== 'function') {
      if (!this.warnedMissing) {
        this.warnedMissing = true;
        console.warn(
          '[waveform-playlist] SnapToGridModifier needs an `axis` option (useTimelineAxis()): it says ' +
            'where the clips are drawn. The drag does not snap while it is missing.'
        );
      }
      return transform;
    }

    // Snap the absolute position (not just the delta) so clips land exactly
    // on grid lines even if they started off-grid.
    if (startSample !== undefined) {
      const snapped = snap(startSample + samplesMoved(axis, startSample, way));
      return screenTransform(operation, pixelsMoved(axis, startSample, snapped - startSample));
    }

    // Fallback: snap delta (no startSample available)
    return screenTransform(operation, pixelsMoved(axis, 0, snap(samplesMoved(axis, 0, way))));
  }

  static configure = configurator(SnapToGridModifier);
}
