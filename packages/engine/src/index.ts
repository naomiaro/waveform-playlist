// Operations (pure functions)
export * from './operations';

// The arrangement: the owner of the tracks, the mix and the undo history
export {
  attachDecodeContext,
  canPlayArrangement,
  createArrangement,
  defaultLoadSource,
  assertClipsOfTrackKind,
  assertNoOverlappingClips,
  findClipOverlap,
  isArrangement,
} from './arrangement';
export type {
  Arrangement,
  ArrangementChangeInfo,
  ArrangementRemovedClip,
  ArrangementRemovedClipCause,
  ArrangementChangeType,
  ArrangementSourceState,
  ArrangementSourcesValue,
  CanPlayArrangementState,
  ClipBounds,
  ClipOverlap,
  CreateArrangementOptions,
  LoadSource,
  MixerChangeOptions,
  RemoveClipOptions,
  RemoveTrackOptions,
  AddClipOptions,
  ArrangementUpdateTrackOptions,
  AddTrackOptions,
  TrackMixerValues,
} from './arrangement';

// Engine class
export { EditorEngine } from './EditorEngine';

// Engine types
export * from './types';
