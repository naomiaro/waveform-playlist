import { isLoadingClip, type ArrangementTrack } from './types';

/**
 * The view both editors start with when they are given none: the zoom, the
 * zoom levels it steps through, and the sample rate assumed before an audio
 * context gives the real one. Engine's `EditorEngine`, React's providers,
 * `useRecording` and `WaveformViewInfoContext` fallback, dawcore's
 * `<daw-editor>` and its inner elements, and webaudio-peaks'
 * `extractPeaksFromBuffer` read these.
 */

/** Samples of audio per pixel (the zoom), when none is given. */
export const DEFAULT_SAMPLES_PER_PIXEL = 1024;

/** The zoom levels zooming in and out steps through, finest first, when none are given. */
export const DEFAULT_ZOOM_LEVELS: readonly number[] = Object.freeze([
  256, 512, 1024, 2048, 4096, 8192,
]);

/** The sample rate in Hz assumed until an audio context gives its own, without audio to go by. */
export const DEFAULT_SAMPLE_RATE = 48000;

/**
 * The sample rate in Hz a view assumes while no audio context gives one: that of
 * the audio its tracks hold (the first loaded clip with an `audioBuffer`), else
 * `DEFAULT_SAMPLE_RATE`. Both editors read it for as long as they have no
 * adapter, and nothing keeps it: it follows the tracks.
 */
export function assumedSampleRate(tracks: readonly Pick<ArrangementTrack, 'clips'>[]): number {
  for (const { clips } of tracks) {
    for (const clip of clips) {
      const rate = isLoadingClip(clip) ? undefined : clip.audioBuffer?.sampleRate;
      if (rate) return rate;
    }
  }
  return DEFAULT_SAMPLE_RATE;
}
