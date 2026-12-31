import type { TrackId } from '@waveform-playlist/core';

/**
 * `viewport-ready` fires once per track when what is on screen of it is drawn;
 * with nothing of it on screen, when its buffer is; with nothing there either,
 * as soon as the drawing begins. It fires again after a change of the look or
 * the view (setViewport with a real change, setConfig, setColorMap,
 * setTrackSettings, setDevicePixelRatio), and not after a clip has moved.
 * `generation` goes up with each of these, and also when a move restarts the
 * drawing.
 */
export interface ViewportReadyDetail {
  readonly trackId: TrackId;
  readonly generation: number;
}

/**
 * `viewport-error` fires when a render (FFT compute, chunk render, or worker
 * crash) fails for non-abort reasons. AbortError / SpectrogramAbortError are
 * NOT surfaced here — they are part of the normal generation-bump flow.
 */
export interface ViewportErrorDetail {
  readonly trackId: TrackId;
  readonly generation: number;
  readonly error: Error;
}

export type SpectrogramOrchestratorEventMap = {
  'viewport-ready': CustomEvent<ViewportReadyDetail>;
  'viewport-error': CustomEvent<ViewportErrorDetail>;
};
