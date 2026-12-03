import { clipSourceSamples } from '@waveform-playlist/core';
import type { AudioClip, ClipTrack, PeakData } from '@waveform-playlist/core';
import type { PeakPipeline } from '../workers/peakPipeline';

/** Host interface for clip peak synchronization. */
export interface ClipPeakSyncHost {
  /** The effective samplesPerPixel for rendering (tick-derived in beats mode). */
  readonly renderSamplesPerPixel: number;
  readonly mono: boolean;
  _clipBuffers: Map<string, AudioBuffer>;
  _clipOffsets: Map<string, { offsetSamples: number; durationSamples: number }>;
  _peaksData: Map<string, PeakData>;
  _peakPipeline: PeakPipeline;
  /** Told when a clip's peaks are made (the zoom floor, a preview to drop). */
  _clipPeaksReady?(clipId: string, audioBuffer: AudioBuffer): void;
}

/**
 * Regenerate peaks for clips that are new or whose offset/duration changed.
 * Handles split (the left half keeps its id with a shorter duration, the
 * right half is a new id; #848) and trim (same ID, changed bounds).
 *
 * Called from the statechange handler when tracksVersion changes.
 */
export function syncPeaksForChangedClips(
  host: ClipPeakSyncHost,
  tracks: readonly ClipTrack[]
): void {
  // Collect all current clip IDs for orphan detection
  const currentClipIds = new Set<string>();

  for (const track of tracks) {
    for (const clip of track.clips) {
      currentClipIds.add(clip.id);

      const cached = host._clipOffsets.get(clip.id);
      const hasPeaks = host._peaksData.has(clip.id) && cached !== undefined;
      const audioBuffer =
        clip.audioBuffer ??
        host._clipBuffers.get(clip.id) ??
        findAudioBufferForClip(host, clip, track);
      // The part of the buffer the clip plays, in the buffer's own samples:
      // peaks need regeneration for a new clip or a changed part.
      const inSource = audioBuffer ? clipSourceSamples(clip, audioBuffer.sampleRate) : null;
      if (
        hasPeaks &&
        (!inSource ||
          (cached.offsetSamples === inSource.offsetSamples &&
            cached.durationSamples === inSource.durationSamples))
      ) {
        continue;
      }
      if (!audioBuffer || !inSource) {
        console.warn(
          '[dawcore] syncPeaksForChangedClips: no AudioBuffer for clip ' +
            clip.id +
            ' — waveform will be blank'
        );
        continue;
      }

      // Update cached state
      host._clipBuffers = new Map(host._clipBuffers).set(clip.id, audioBuffer);
      host._clipOffsets = new Map(host._clipOffsets).set(clip.id, inSource);

      // Generate peaks asynchronously
      host._peakPipeline
        .generatePeaks(
          audioBuffer,
          host.renderSamplesPerPixel,
          host.mono,
          inSource.offsetSamples,
          inSource.durationSamples
        )
        .then((peakData) => {
          host._peaksData = new Map(host._peaksData).set(clip.id, peakData);
          host._clipPeaksReady?.(clip.id, audioBuffer);
        })
        .catch((err) => {
          console.warn(
            '[dawcore] Failed to generate peaks for clip ' + clip.id + ': ' + String(err)
          );
        });
    }
  }

  // Clean up orphaned entries for clip IDs no longer in any track
  // (e.g., a clip removed, or a whole track undone away)
  cleanupOrphanedClipData(host, currentClipIds);
}

/**
 * Remove entries from per-clip Maps for clip IDs that no longer exist in any track.
 * Prevents memory leaks from orphaned AudioBuffer references after split operations.
 */
function cleanupOrphanedClipData(host: ClipPeakSyncHost, currentClipIds: Set<string>): void {
  let buffersChanged = false;
  let peaksChanged = false;

  for (const id of host._clipBuffers.keys()) {
    if (!currentClipIds.has(id)) {
      host._clipBuffers.delete(id);
      buffersChanged = true;
    }
  }
  let offsetsChanged = false;
  for (const id of host._clipOffsets.keys()) {
    if (!currentClipIds.has(id)) {
      host._clipOffsets.delete(id);
      offsetsChanged = true;
    }
  }
  for (const id of host._peaksData.keys()) {
    if (!currentClipIds.has(id)) {
      host._peaksData.delete(id);
      peaksChanged = true;
    }
  }

  // Reassign Maps that changed — _peaksData is @state() (triggers Lit re-render),
  // _clipBuffers uses reference identity for change detection in syncPeaksForChangedClips
  if (buffersChanged) {
    host._clipBuffers = new Map(host._clipBuffers);
  }
  if (offsetsChanged) {
    host._clipOffsets = new Map(host._clipOffsets);
  }
  if (peaksChanged) {
    host._peaksData = new Map(host._peaksData);
  }
}

/** Find an AudioBuffer for a clip by checking siblings on the same track. */
function findAudioBufferForClip(
  host: ClipPeakSyncHost,
  clip: AudioClip,
  track: ClipTrack
): AudioBuffer | null {
  for (const sibling of track.clips) {
    if (sibling.id === clip.id) continue;
    const buf = host._clipBuffers.get(sibling.id);
    if (buf) return buf;
  }
  return null;
}
