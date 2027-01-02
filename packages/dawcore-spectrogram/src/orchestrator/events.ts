import type { TrackId } from '@waveform-playlist/core';

/**
 * `viewport-ready` fires once per track when the browser has what is on screen of
 * it; with nothing of it on screen, its buffer; with nothing there either, as soon
 * as the drawing begins. It fires again for the tracks that look different (setConfig,
 * setColorMap, setTrackSettings), for every track after another range, zoom, rate or
 * pixel ratio, and not after a clip has moved. `generation` goes up with another look,
 * zoom, rate or pixel ratio; not with every event.
 */
export interface ViewportReadyDetail {
  readonly trackId: TrackId;
  readonly generation: number;
}

/**
 * `viewport-error` fires when a render (FFT compute, chunk render, or worker
 * crash) fails for non-abort reasons. AbortError / SpectrogramAbortError are
 * NOT surfaced here — a stopped computation is asked for again. Once per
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
