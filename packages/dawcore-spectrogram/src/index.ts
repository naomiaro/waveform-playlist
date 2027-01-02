// Computation
export {
  computeSpectrogram,
  computeSpectrogramMono,
  getColorMap,
  getFrequencyScale,
  pixelColumnToFrame,
  pixelRowToBin,
  computePaddedFftRange,
} from './computation';
export type {
  FrequencyScaleName,
  PixelColumnToFrameParams,
  PixelRowToBinParams,
  PaddedFftRangeParams,
} from './computation';

// Worker
export { createSpectrogramWorker, SpectrogramAbortError } from './worker';
export { createSpectrogramWorkerPool } from './worker';
export type {
  SpectrogramWorkerApi,
  SpectrogramWorkerFFTParams,
  SpectrogramWorkerRenderChunksParams,
} from './worker';

// Orchestrator
export { SpectrogramOrchestrator, ColorLUTCache, groupContiguousChunks } from './orchestrator';
export type {
  SpectrogramOrchestratorOptions,
  SpectrogramTrackSettings,
  ClipRegistration,
  CanvasRegistration,
  ViewportState,
  ViewportReadyDetail,
  ViewportBounds,
  ChunkLike,
} from './orchestrator';
