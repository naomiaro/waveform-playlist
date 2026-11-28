/**
 * Checks a track must pass before it enters an arrangement. Each throws
 * before anything has changed (#756).
 */

import { assertTrackKind, isLoadingClip } from '@waveform-playlist/core';
import type { ArrangementTrack, ClipTrack } from '@waveform-playlist/core';
import { trackClipSpans } from '../operations/clipOperations';

/**
 * A track holds audio clips or MIDI clips, never both (#756). A clip that is
 * still loading is an audio clip (its source becomes an AudioBuffer, and it
 * has no `midiNotes`), so a MIDI track that holds one is refused like a MIDI
 * track that holds a loaded audio clip. No state of an arrangement therefore
 * has a loading clip on a MIDI track.
 */
export function assertClipsOfTrackKind(track: ArrangementTrack): void {
  // Whatever else a loading clip carries (plain JavaScript can give it
  // `midiNotes`), it is read as an audio clip: that is what it will become.
  const clips = track.clips.map((clip) =>
    isLoadingClip(clip) ? { id: clip.id, name: clip.name } : clip
  );
  assertTrackKind({ ...track, clips } as ClipTrack);
}

/** Readers address a clip by its id within its track, so two clips of one id cannot be told apart. */
export function assertUniqueClipIds(track: ArrangementTrack): void {
  const seen = new Set<string>();
  for (const clip of track.clips) {
    if (seen.has(clip.id)) {
      throw new Error(
        `[waveform-playlist] Track "${track.id}" has a duplicate clip id "${clip.id}". ` +
          'Clip ids must be unique within a track.'
      );
    }
    seen.add(clip.id);
  }
}

/** The rate a loading clip's span is counted at when the track holds no loaded clip. */
const SPAN_RATE_WITHOUT_AUDIO = 48000;

/**
 * Clips on a track do not overlap (maintainer, #748 and #859): not two
 * loaded clips, not a loaded clip and a loading clip of known length, and
 * no clip starts inside another or where a clip of unknown length starts.
 * Spans are counted at the rate of the track's loaded clips, the rate edits
 * use; with none, at any rate: both ends of a loading clip are rounded from
 * their own time, so clips that do not overlap in seconds do not at any rate.
 */
export function assertNoOverlappingClips(track: ArrangementTrack): void {
  const loaded = track.clips.find((clip) => !isLoadingClip(clip));
  const rate = loaded && !isLoadingClip(loaded) ? loaded.sampleRate : SPAN_RATE_WITHOUT_AUDIO;
  const spans = trackClipSpans(track.clips, rate);
  for (let i = 1; i < spans.length; i++) {
    const before = spans[i - 1];
    const after = spans[i];
    if (before.startSample + before.durationSamples > after.startSample) {
      throw new Error(
        `[waveform-playlist] Track "${track.id}": clip "${before.id}" overlaps clip ` +
          `"${after.id}". Clips on a track cannot overlap.`
      );
    }
  }
}

/** Mixer values, adapter nodes and every edit are keyed by track id. */
export function assertUniqueTrackIds(tracks: readonly ArrangementTrack[]): void {
  const seen = new Set<string>();
  for (const track of tracks) {
    if (seen.has(track.id)) throw duplicateTrackId(track.id);
    seen.add(track.id);
  }
}

export function duplicateTrackId(trackId: string): Error {
  return new Error(
    `[waveform-playlist] Duplicate track id "${trackId}". Track ids must be unique in an arrangement.`
  );
}
