// @waveform-playlist/browser/web-audio: `WebAudioProvider` and what works
// under it alone. It loads no engine: the app passes `createAdapter`
// (`useToneAdapter` from `@waveform-playlist/browser/tone-adapter` for the
// Tone.js engine). The parts that work under both providers are in the
// package's main entry.

export { WebAudioProvider } from './WebAudioProvider';
export type { WebAudioProviderProps, TrackState } from './WebAudioProvider';
export type { CreateAdapter } from './playout/createAdapter';

export {
  useArrangement,
  useEditorControls,
  useEngineRefs,
  useTimeline,
  useMixer,
  useTrackReorderPreview,
  useLoop,
  useSelectedTrackId,
  useUndoRedo,
} from './contexts/providerContexts';
export type {
  EditorControlsContextValue,
  EngineRefsContextValue,
  TimelineContextValue,
  MixerContextValue,
  TrackReorderPreviewContextValue,
  LoopContextValue,
  SelectedTrackIdContextValue,
  UndoRedoContextValue,
} from './contexts/providerContexts';
export type { TrackDragPreview } from './utils/trackOrderPreview';

export {
  useClipDragHandlers,
  useClipSplitting,
  useCreateArrangement,
  useArrangementTracks,
  useArrangementSources,
} from './hooks';
export type { UseClipSplittingResult, UseCreateArrangementOptions } from './hooks';

export {
  LoopButton,
  SetLoopRegionButton,
  ZoomInButton,
  ZoomOutButton,
  MasterVolumeControl,
  Waveform,
  WaveformEditor,
  WaveformRoot,
  WaveformLoopRegion,
  WaveformTrackControls,
  WaveformRecordingPreview,
  DefaultTrackControls,
  TrackName,
  TrackMuteButton,
  TrackSoloButton,
  TrackVolumeSlider,
  TrackPanSlider,
  TrackMenuButton,
  TrackReorderGrip,
  TrackRemoveButton,
  useTrack,
} from './components';
export type {
  DefaultTrackControlsProps,
  TrackContextValue,
  TrackRemoveButtonProps,
  TrackReorderGripProps,
  TrackSliderProps,
  TrackToggleButtonProps,
} from './components';
export { useTrackReorderHandle } from './hooks/useTrackReorderHandle';
export type { TrackReorderHandle } from './hooks/useTrackReorderHandle';
export type { WaveformProps, WaveformEditorProps } from './components/Waveform';
export type { WaveformRootProps } from './components/WaveformRoot';
export type { WaveformRecordingPreviewProps } from './components/TrackRows';
export type { WaveformTrackControlsProps } from './components/TrackControlsColumn';
export type { WaveformRecordingState } from './components/visualizationLayout';
export { useRecordingSession } from './hooks/useRecordingSession';
export type { RecordingSessionOptions } from './hooks/useRecordingSession';

// Spectrogram integration context (the multitrack root draws spectrograms)
export {
  SpectrogramIntegrationContext,
  useSpectrogramIntegration,
} from './SpectrogramIntegrationContext';
export type { SpectrogramIntegration } from './SpectrogramIntegrationContext';

// Clip drag, trim, snap and collision
export { ClipInteractionProvider } from './components/ClipInteractionProvider';
export type { ClipInteractionProviderProps } from './components/ClipInteractionProvider';
export {
  ClipInteractionOptions,
  useClipInteractionEnabled,
} from './contexts/ClipInteractionContext';
export type { ClipInteractionOptionsProps } from './contexts/ClipInteractionContext';
