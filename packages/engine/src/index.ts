// Operations (pure functions)
export * from './operations';

// The arrangement: the owner of the tracks, the mix and the undo history
export {
  attachDecodeContext,
  createArrangement,
  defaultLoadSource,
  takeRefusal,
  takeNotSaved,
  trackRemovalRefusal,
  callPastAdapter,
  assertClipsOfTrackKind,
  assertNoOverlappingClips,
  findAddedClipOverlap,
  findClipOverlap,
  isArrangement,
} from './arrangement';
export type {
  AdapterFailure,
  Arrangement,
  ArrangementChangeInfo,
  ArrangementEdit,
  ArrangementRemovedClip,
  ArrangementRemovedClipCause,
  ArrangementChangeType,
  ArrangementFailure,
  ArrangementSourceState,
  ArrangementSourcesValue,
  ClipBounds,
  ClipOverlap,
  CreateArrangementOptions,
  LoadSource,
  LoadMidiSource,
  MidiSource,
  MidiSourceTrack,
  MixerChangeOptions,
  RemoveClipOptions,
  SetMusicalTimeOptions,
  RemoveTrackOptions,
  AddClipOptions,
  ArrangementUpdateTrackOptions,
  AddTrackOptions,
  TrackMixerValues,
  RecordingTake,
  TakePhase,
} from './arrangement';

// Engine class
export { EditorEngine } from './EditorEngine';

// A running take and the playback around it: for the two editors
export {
  attachPlayback,
  playStateChanged,
  endTakes,
  playbackSampleRate,
  playbackSamplesPerPixel,
  takeSkip,
  takePosition,
} from './arrangement';

// What an arrangement says to a screen reader: for the two editors and a capture
export { announceArrangement, announceFailure } from './arrangement';

// Moving and trimming a clip, by a drag and without one: for the two editors
export { clipFacts, clipRows, createClipEditing, isClipInPlace } from './arrangement';
export type {
  ClipEdit,
  ClipEditing,
  ClipEditingHost,
  ClipFacts,
  ClipStepView,
} from './arrangement';

// Where a MIDI clip is at the tempo of a song: for the two editors
export { midiClipAt, songTempoOf } from './arrangement';

// The MIDI tracks of an export: for the two editors
export { prepareExportMidi, warnMidiLeftOut } from './exportMidi';
export type { ExportMidi } from './exportMidi';

// Engine types
export * from './types';
