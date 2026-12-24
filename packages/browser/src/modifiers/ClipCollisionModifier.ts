import {
  Modifier,
  configurator,
  type DragDropManager,
  type DragOperation,
} from '@dnd-kit/abstract';
import { constrainClipDrag, trackClipSpans } from '@waveform-playlist/engine';
import { isLoadingClip } from '@waveform-playlist/core';
import type { ArrangementTrack, AudioClip, ClipId, TrackId } from '@waveform-playlist/core';
import { trackOfDragData } from '../utils/clipDragData';

interface ClipCollisionOptions {
  /**
   * The tracks to check against, or a function returning them: the
   * arrangement's (`arrangement.getTracks()`), so that a clip still loading
   * is a neighbour as it is for `moveClip` (#859); a `ClipTrack` of loaded
   * clips works too. Pass a function
   * (reading a ref, say) to keep the configured modifier's identity stable while
   * tracks change, so the modifiers array handed to DragDropProvider is not
   * rebuilt on every edit.
   */
  tracks: readonly ArrangementTrack[] | (() => readonly ArrangementTrack[]);
  /** The zoom: samples of the view per pixel. */
  samplesPerPixel: number;
  /** The view's sample rate (`useAudioSettings().sampleRate`): a pixel is `samplesPerPixel / sampleRate` seconds. */
  sampleRate: number;
}

/**
 * Modifier that constrains clip drag movement to prevent overlaps.
 *
 * For clip move operations: constrains horizontal transform to valid positions
 * using the engine's collision detection.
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
  private warnedNoSampleRate = false;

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

    const { samplesPerPixel, sampleRate } = this.options;
    // No rate, no seconds per pixel: leave the drag alone (the arrangement
    // constrains the move itself on release) and say so once.
    if (!(sampleRate > 0)) {
      if (!this.warnedNoSampleRate) {
        this.warnedNoSampleRate = true;
        console.warn(
          '[waveform-playlist] ClipCollisionModifier needs a `sampleRate` option ' +
            '(useAudioSettings().sampleRate): clip times are seconds, and a pixel is ' +
            'samplesPerPixel / sampleRate seconds. The drag is not constrained while it is missing.'
        );
      }
      return transform;
    }
    const tracks =
      typeof this.options.tracks === 'function' ? this.options.tracks() : this.options.tracks;
    const track = trackOfDragData(tracks, data);
    if (!track) return transform;

    const clip = track.clips.find((c): c is AudioClip => c.id === clipId && !isLoadingClip(c));
    if (!clip) return transform;

    // Convert pixel delta to seconds, constrain as moveClip will (loading
    // clips are neighbours too), convert back
    const secondsPerPixel = samplesPerPixel / sampleRate;
    const sortedClips = trackClipSpans(track.clips);
    const constrainedDelta = constrainClipDrag(
      clip,
      transform.x * secondsPerPixel,
      sortedClips,
      sortedClips.indexOf(clip)
    );

    return { x: constrainedDelta / secondsPerPixel, y: 0 };
  }

  static configure = configurator(ClipCollisionModifier);
}
