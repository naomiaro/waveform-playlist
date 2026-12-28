import type { ClipId } from '@waveform-playlist/core';
import { useCallback } from 'react';
import { MIN_CLIP_DURATION_SECONDS, clipEndUnits, clipTimeUnits } from '@waveform-playlist/core';
import {
  calculateSplitPoint,
  callPastAdapter,
  canSplitAt,
  songTempoOf,
} from '@waveform-playlist/engine';
import {
  useArrangement,
  useAudioSettings,
  usePlaybackRefs,
  useZoom,
  useSelectedTrackId,
} from '../contexts/providerContexts';
import { loadedClipsOf } from '../utils/loadedTracks';

export interface UseClipSplittingResult {
  splitClipAtPlayhead: () => boolean;
  splitClipAt: (clipId: ClipId, splitTime: number) => boolean;
}

/**
 * Hook for splitting clips at the playhead or at a specific time
 *
 * Splitting is one `arrangement.splitClip()` on the provider's arrangement
 * (`useArrangement()`): an undo step, engine or not; the engine and the view
 * follow the arrangement. Throws outside `WebAudioProvider`. The
 * split point is snapped at the provider's zoom level (`useZoom()`).
 *
 * @returns Object with split functions
 *
 * @example
 * ```tsx
 * const { splitClipAtPlayhead } = useClipSplitting();
 *
 * // On a button of your own. For the S key, render <KeyboardShortcuts clipSplitting />.
 * <button onClick={splitClipAtPlayhead}>Split</button>
 * ```
 */
export const useClipSplitting = (): UseClipSplittingResult => {
  const arrangement = useArrangement();
  const { samplesPerPixel } = useZoom();
  const { sampleRate } = useAudioSettings();
  const { visualTimeRef } = usePlaybackRefs();
  const { selectedTrackId } = useSelectedTrackId();

  /**
   * Split a specific clip at a given time
   *
   * @param clipId - Id of the clip, on whichever track holds it
   * @param splitTime - Timeline position where to split (in seconds)
   * @returns true if the arrangement took the split, also when the playout adapter threw on
   * the split (the provider reports it, `onAdapterError`); false otherwise
   * (an invalid split point, a split the arrangement refused, a clip id no track
   * holds, or a clip still loading: nothing changes).
   */
  const splitClipAt = useCallback(
    (clipId: ClipId, splitTime: number): boolean => {
      // A clip still loading cannot be split.
      const clip = arrangement
        .getTracks()
        .flatMap(loadedClipsOf)
        .find((c) => c.id === clipId);
      if (!clip) return false;

      // The split time snapped down to a pixel boundary of the view (samples
      // at the provider's rate), then back to seconds for the arrangement.
      const splitSample = Math.round(splitTime * sampleRate);
      const snappedSplit = calculateSplitPoint(splitSample, samplesPerPixel) / sampleRate;

      // Validate before committing to the arrangement, which also validates the split.
      // Duplicated here to provide early user feedback via console.warn.
      if (!canSplitAt(clip, snappedSplit, MIN_CLIP_DURATION_SECONDS, songTempoOf(arrangement))) {
        console.warn('Split point is invalid (outside bounds or too close to edge)');
        return false;
      }

      try {
        // A split the playout adapter threw on stands: the provider reports the
        // error (`onAdapterError`).
        callPastAdapter(arrangement, () => arrangement.splitClip(clip.id, snappedSplit));
      } catch (error) {
        console.warn('[waveform-playlist] The split was refused: ' + String(error));
        return false;
      }
      return true;
    },
    [arrangement, samplesPerPixel, sampleRate]
  );

  /**
   * Split clip at the current playhead position on the selected track
   * If no track is selected, does nothing
   *
   * @returns true if a clip was split, false otherwise
   */
  const splitClipAtPlayhead = useCallback((): boolean => {
    // If no track is selected, cannot split
    if (!selectedTrackId) {
      console.warn('[waveform-playlist] No track selected — click a clip to select a track first');
      return false;
    }

    // Find the selected track
    const track = arrangement.getTracks().find((t) => t.id === selectedTrackId);
    if (!track) {
      console.warn('Selected track not found');
      return false;
    }

    // Where the playhead is drawn and heard, as in `<daw-editor>`: the raw
    // position runs ahead of it during playback (on Tone.js 0.1 s and the output latency).
    const currentTime = visualTimeRef.current;

    // Find clip at current time on the selected track
    for (const clip of loadedClipsOf(track)) {
      // Within this clip, not at its boundaries: compared on the clip-time grid
      const at = clipTimeUnits(currentTime);
      if (at > clipTimeUnits(clip.start) && at < clipEndUnits(clip)) {
        // Found a clip! Split it
        return splitClipAt(clip.id, currentTime);
      }
    }

    console.warn(`[waveform-playlist] No clip found at playhead position on track "${track.name}"`);
    return false;
  }, [arrangement, visualTimeRef, selectedTrackId, splitClipAt]);

  return {
    splitClipAtPlayhead,
    splitClipAt,
  };
};
