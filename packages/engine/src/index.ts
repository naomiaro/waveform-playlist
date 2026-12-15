// Operations (pure functions)
export * from './operations';

// The arrangement: the owner of the tracks, the mix and the undo history
export {
  attachDecodeContext,
  createArrangement,
  defaultLoadSource,
  takeRefusal,
  callPastAdapter,
  assertClipsOfTrackKind,
  assertNoOverlappingClips,
  findClipOverlap,
  isArrangement,
} from './arrangement';
export type {
  AdapterFailure,
  Arrangement,
  ArrangementChangeInfo,
  ArrangementRemovedClip,
  ArrangementRemovedClipCause,
  ArrangementChangeType,
  ArrangementSourceState,
  ArrangementSourcesValue,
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
