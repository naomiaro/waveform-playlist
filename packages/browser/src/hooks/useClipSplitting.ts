import { useCallback } from 'react';
import { MIN_CLIP_DURATION_SECONDS, clipEndUnits, clipTimeUnits } from '@waveform-playlist/core';
import { calculateSplitPoint, canSplitAt } from '@waveform-playlist/engine';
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
  splitClipAt: (trackId: string, clipId: string, splitTime: number) => boolean;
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
 * // In keyboard handler
 * const handleKeyPress = (e: KeyboardEvent) => {
 *   if (e.key === 's' || e.key === 'S') {
 *     splitClipAtPlayhead();
 *   }
 * };
 * ```
 */
export const useClipSplitting = (): UseClipSplittingResult => {
  const arrangement = useArrangement();
  const { samplesPerPixel } = useZoom();
  const { sampleRate } = useAudioSettings();
  const { currentTimeRef } = usePlaybackRefs();
  const { selectedTrackId } = useSelectedTrackId();

  /**
   * Split a specific clip at a given time
   *
   * @param trackId - Id of the track containing the clip
   * @param clipId - Id of the clip
   * @param splitTime - Timeline position where to split (in seconds)
   * @returns true if pre-validation passed and the arrangement was called, false otherwise
   * (also for a track id or clip id that is not there, or a clip still loading:
   * nothing changes). Note: splitClip() returns void so a true here assumes the
   * arrangement accepted the split (it performs its own canSplitAt check).
   */
  const splitClipAt = useCallback(
    (trackId: string, clipId: string, splitTime: number): boolean => {
      const track = arrangement.getTracks().find((t) => t.id === trackId);
      if (!track) return false;

      // A clip still loading cannot be split.
      const clip = loadedClipsOf(track).find((c) => c.id === clipId);
      if (!clip) return false;

      // The split time snapped down to a pixel boundary of the view (samples
      // at the provider's rate), then back to seconds for the arrangement.
      const splitSample = Math.round(splitTime * sampleRate);
      const snappedSplit = calculateSplitPoint(splitSample, samplesPerPixel) / sampleRate;

      // Pre-flight validation before sending to engine (engine also validates internally).
      // Duplicated here to provide early user feedback via console.warn.
      if (!canSplitAt(clip, snappedSplit, MIN_CLIP_DURATION_SECONDS)) {
        console.warn('Split point is invalid (outside bounds or too close to edge)');
        return false;
      }

      arrangement.splitClip(track.id, clip.id, snappedSplit);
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

    // Use ref for real-time position during playback (state updates are throttled)
    const currentTime = currentTimeRef.current;

    // Find clip at current time on the selected track
    for (const clip of loadedClipsOf(track)) {
      // Within this clip, not at its boundaries: compared on the clip-time grid
      const at = clipTimeUnits(currentTime);
      if (at > clipTimeUnits(clip.start) && at < clipEndUnits(clip)) {
        // Found a clip! Split it
        return splitClipAt(track.id, clip.id, currentTime);
      }
    }

    console.warn(`[waveform-playlist] No clip found at playhead position on track "${track.name}"`);
    return false;
  }, [arrangement, currentTimeRef, selectedTrackId, splitClipAt]);

  return {
    splitClipAtPlayhead,
    splitClipAt,
  };
};
