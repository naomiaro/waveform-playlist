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
  useSelectedClipId,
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
  SelectedClipIdContextValue,
  UndoRedoContextValue,
} from './contexts/providerContexts';
export type { TrackDragPreview } from './utils/trackOrderPreview';

export {
  useClipDragHandlers,
  useClipSplitting,
  useCreateArrangement,
  useArrangementTracks,
  useMusicalTime,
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
export { ClipControls } from './components/ClipControls';
export type { ClipControlsProps } from './components/ClipControls';
export type { WaveformRecordingPreviewProps } from './components/TrackRows';
export type { WaveformTrackControlsProps } from './components/TrackControlsColumn';
export type { WaveformRecordingState } from './components/visualizationLayout';

// Spectrogram integration context (the multitrack root draws spectrograms)
export {
  SpectrogramIntegrationContext,
  useSpectrogramIntegration,
} from './SpectrogramIntegrationContext';
export type { SpectrogramIntegration } from './SpectrogramIntegrationContext';

// Clip drag, trim, snap and collision
export { ClipInteractionProvider } from './components/ClipInteractionProvider';
export type { ClipInteractionProviderProps } from './components/ClipInteractionProvider';
export { useClipInteractionEnabled } from './contexts/ClipInteractionContext';
