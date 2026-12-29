import { ArrangementImpl } from './Arrangement';
import type { Arrangement, CreateArrangementOptions } from './types';

export type {
  Arrangement,
  ArrangementChangeInfo,
  ArrangementEdit,
  ArrangementRemovedClip,
  ArrangementRemovedClipCause,
  ArrangementChangeType,
  ClipBounds,
  CreateArrangementOptions,
  MixerChangeOptions,
  RemoveClipOptions,
  SetMusicalTimeOptions,
  RemoveTrackOptions,
  AddClipOptions,
  ArrangementUpdateTrackOptions,
  AddTrackOptions,
} from './types';
export type { TrackMixerValues } from './mixer';
export type { ArrangementSourceState, ArrangementSourcesValue } from './sources';
export { announceArrangement } from './announce';
export {
  announceFailure,
  attachDecodeContext,
  attachPlayback,
  playStateChanged,
  isArrangement,
  playbackSampleRate,
  playbackSamplesPerPixel,
  takeSkip,
  takePosition,
} from './attach';
export type { ArrangementFailure, ArrangementPlayback } from './attach';
export { defaultLoadSource } from './loadSource';
export { takeNotSaved, takeRefusal, trackRemovalRefusal } from './takeRefusal';
export { endTakes } from './takes';
export type { RecordingTake, TakePhase } from './takes';
export { callPastAdapter } from './adapterFailure';
export type { AdapterFailure } from './adapterFailure';
export {
  assertClipsOfTrackKind,
  assertNoOverlappingClips,
  findAddedClipOverlap,
  findClipOverlap,
} from './validate';
export type { ClipOverlap } from './validate';
export { clipFacts, clipRows, createClipEditing } from './clipEditing';
export { isClipInPlace } from './clipEdits';
export { midiClipAt } from './midiClips';
export { songTempoOf } from '../musicalTime';
export type {
  ClipEdit,
  ClipEditing,
  ClipEditingHost,
  ClipFacts,
  ClipStepView,
} from './clipEditing';
export type { LoadSource } from './loadSource';
export type { LoadMidiSource, MidiSource, MidiSourceTrack } from './loadMidiSource';

/**
 * Make an arrangement: the owner of the tracks, the mix and the undo
 * history. It needs no engine; give it to `new EditorEngine({ arrangement })`
 * to play it, and to the next engine when that one is disposed.
 */
export function createArrangement(options: CreateArrangementOptions = {}): Arrangement {
  return new ArrangementImpl(options);
}
