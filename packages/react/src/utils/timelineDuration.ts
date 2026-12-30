import { clipEndUnits, clipTimeSeconds } from '@waveform-playlist/core';
import type { ClipTrack } from '@waveform-playlist/core';

/**
 * Timeline length in seconds: the end of the last clip across all tracks,
 * compared on the clip-time grid as every clip time is.
 */
export function timelineDuration(tracks: readonly ClipTrack[]): number {
  let end = 0;
  for (const track of tracks) {
    for (const clip of track.clips) {
      end = Math.max(end, clipEndUnits(clip));
    }
  }
  return clipTimeSeconds(end);
}
