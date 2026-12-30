import { clipSourceSamples } from '@waveform-playlist/core';
import type { TrackClip, TrackId } from '@waveform-playlist/core';

/**
 * What a clip gives the spectrogram: its audio, the track that draws it, and
 * the part of the buffer it plays, in the buffer's own samples. The
 * orchestrator's registration holds the same four. New audio or another track
 * needs a registration again; another part of the same audio (a trim, a slip,
 * a split's left half) is told with `setClipPart`.
 */
export interface SpectrogramPart {
  readonly buffer: AudioBuffer;
  readonly trackId: TrackId;
  readonly offsetSamples: number;
  readonly durationSamples: number;
}

/** Whether two parts are of the same audio on the same track. */
export const isSameAudio = (a: SpectrogramPart, b: SpectrogramPart): boolean =>
  a.buffer === b.buffer && a.trackId === b.trackId;

/**
 * The part of `clip` on `trackId`: `previous` itself when nothing in it
 * changed, else a new record. `clipAudioChanges` compares by identity, so it
 * sees a change only when one of the four fields changed.
 */
export function spectrogramPart(
  previous: SpectrogramPart | null | undefined,
  buffer: AudioBuffer,
  trackId: TrackId,
  clip: Pick<TrackClip, 'start' | 'duration' | 'offset'>
): SpectrogramPart {
  const { offsetSamples, durationSamples } = clipSourceSamples(clip, buffer.sampleRate);
  if (
    previous &&
    previous.buffer === buffer &&
    previous.trackId === trackId &&
    previous.offsetSamples === offsetSamples &&
    previous.durationSamples === durationSamples
  ) {
    return previous;
  }
  return { buffer, trackId, offsetSamples, durationSamples };
}
