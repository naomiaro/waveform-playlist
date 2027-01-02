import { clipSourceSamples } from '@waveform-playlist/core';
import type { TrackClip, TrackId } from '@waveform-playlist/core';
import type { CanvasRegistration, ClipRegistration } from '@dawcore/spectrogram';

/** What a clip of `trackId` gives the spectrogram, in samples of its own audio. */
export function spectrogramClip(
  clip: Pick<TrackClip, 'id' | 'start' | 'duration' | 'offset'>,
  audio: AudioBuffer,
  trackId: TrackId
): ClipRegistration {
  return {
    clipId: clip.id,
    trackId,
    // Its channels are read only when the workers do not have it yet.
    audio,
    get channelData() {
      return Array.from({ length: audio.numberOfChannels }, (_, i) => audio.getChannelData(i));
    },
    sampleRate: audio.sampleRate,
    ...clipSourceSamples(clip, audio.sampleRate),
  };
}

/** The part of a clip's audio at `times`, in samples of the audio it has when this is read. */
export function spectrogramPart(
  times: Pick<TrackClip, 'start' | 'duration' | 'offset'>,
  sampleRate: () => number
): NonNullable<CanvasRegistration['part']> {
  return {
    get offsetSamples() {
      return clipSourceSamples(times, sampleRate()).offsetSamples;
    },
    get durationSamples() {
      return clipSourceSamples(times, sampleRate()).durationSamples;
    },
  };
}
