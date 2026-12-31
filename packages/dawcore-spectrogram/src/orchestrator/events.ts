import type { TrackId } from '@waveform-playlist/core';

/**
 * `viewport-ready` fires once per track when the browser has what is on screen of
 * it; with nothing of it on screen, its buffer; with nothing there either, as soon
 * as the drawing begins. It fires again after a change of the look or the view
 * (setViewport with a real change, setConfig, setColorMap, setTrackSettings,
 * setDevicePixelRatio), and not after a clip has moved. `generation` goes up when
 * everything is drawn again (another look, zoom or rate), and when a scroll or a
 * move stops a draw under way; not with every event.
 */
export interface ViewportReadyDetail {
  readonly trackId: TrackId;
  readonly generation: number;
}

/**
 * `viewport-error` fires when a render (FFT compute, chunk render, or worker
 * crash) fails for non-abort reasons. AbortError / SpectrogramAbortError are
 * NOT surfaced here — they are part of the normal generation-bump flow. Once per
 * track and pass, also when several of its clips fail.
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
