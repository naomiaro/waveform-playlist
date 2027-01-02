export { SpectrogramOrchestrator } from './SpectrogramOrchestrator';
export type {
  SpectrogramOrchestratorOptions,
  SpectrogramTrackSettings,
  ClipRegistration,
  CanvasRegistration,
  ViewportState,
} from './registrations';
export type { ViewportReadyDetail } from './events';
export { classifyViewport } from './viewport-classify';
export type { CanvasMeta, ViewportBounds, ClassifiedTiers } from './viewport-classify';
export { groupContiguousChunks } from './chunk-grouping';
export type { ChunkLike } from './chunk-grouping';
export { ColorLUTCache } from './color-lut-cache';
