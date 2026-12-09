/**
 * The view both editors start with when they are given none: the zoom, the
 * zoom levels it steps through, and the sample rate assumed before an audio
 * context gives the real one. Engine's `EditorEngine`, browser's providers,
 * dawcore's `<daw-editor>` and its inner elements, recording's `useRecording`,
 * ui-components' `WaveformViewInfoContext` fallback and webaudio-peaks'
 * `extractPeaksFromBuffer` read these.
 */

/** Samples of audio per pixel (the zoom), when none is given. */
export const DEFAULT_SAMPLES_PER_PIXEL = 1024;

/** The zoom levels zooming in and out steps through, finest first, when none are given. */
export const DEFAULT_ZOOM_LEVELS: readonly number[] = Object.freeze([
  256, 512, 1024, 2048, 4096, 8192,
]);

/** The sample rate in Hz assumed until an audio context gives its own. */
export const DEFAULT_SAMPLE_RATE = 48000;
