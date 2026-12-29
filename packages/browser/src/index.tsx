// @waveform-playlist/browser: what works under both providers. It names no
// playout engine, as code or as a type (#892). The providers and what works
// under one of them alone are in their own entries:
// `@waveform-playlist/browser/web-audio`, `@waveform-playlist/browser/media-element`;
// the Tone.js engine is `@waveform-playlist/browser/tone-adapter`, and the
// Tone.js effects, export and meters are `@waveform-playlist/browser/tone`.

export type { ClipPeaks, TrackClipPeaks } from './WebAudioProvider';

// The context hooks of both providers (#688).
export {
  useIsPlaying,
  useCurrentTime,
  useSelection,
  useActiveAnnotation,
  useAnnotations,
  useAnnotationOptions,
  usePlaybackControls,
  useAnnounce,
  usePlaybackRefs,
  useAudioSettings,
  useDisplaySettings,
  useZoom,
  useTimelineAxis,
} from './contexts/providerContexts';
export type {
  FrameData,
  IsPlayingContextValue,
  CurrentTimeContextValue,
  SelectionContextValue,
  ActiveAnnotationContextValue,
  AnnotationsContextValue,
  PlaybackControlsContextValue,
  PlaybackRefsContextValue,
  AudioSettingsContextValue,
  DisplaySettingsContextValue,
  ZoomContextValue,
  AnnotationOptionsContextValue,
} from './contexts/providerContexts';
export type { AnnotationPreviewHandle } from './hooks';
export {
  useAnnotationDragHandlers,
  useAnnotationsWithPreview,
  useAnnotationKeyboardControls,
  useDragSensors,
  useKeyboardShortcuts,
  usePlaybackShortcuts,
  useTimeFormat,
  useCreateAnnotationStore,
  useStoredAnnotations,
} from './hooks';
export type {
  UsePlaybackShortcutsOptions,
  UsePlaybackShortcutsReturn,
  UseKeyboardShortcutsOptions,
  DragSensorOptions,
  TimeFormatControls,
} from './hooks';

export {
  PlayPauseButton,
  StopButton,
  RewindButton,
  FastForwardButton,
  SkipBackwardButton,
  SkipForwardButton,
  ClearAllButton,
  TimeFormatSelect,
  AudioPosition,
  SelectionTimeInputs,
  AutomaticScrollCheckbox,
  AnnotationList,
  WaveformTimescale,
  WaveformTracks,
  WaveformClipHeaders,
  WaveformFades,
  WaveformGrid,
  WaveformAnnotationBoxes,
  WaveformViewOptions,
  WaveformSelection,
  WaveformPlayhead,
  KeyboardShortcuts,
} from './components';
export type { AudioPositionProps } from './components';
export type { KeyboardShortcutsProps } from './components/KeyboardShortcuts';
export type { ClearAllButtonProps, PlayPauseButtonProps } from './components/PlaybackControls';
export type { WaveformTimescaleProps } from './components/waveformParts';
export type { WaveformTracksProps } from './components/TrackRows';
export type { WaveformPlayheadProps } from './components/VisualizationOverlays';
export type { WaveformAnnotationBoxesProps } from './components/WaveformAnnotationBoxes';
export type { WaveformViewOptionsProps } from './components/WaveformViewOptions';
export type { AnnotationListProps } from './components/AnnotationList';
export type { AnnotationListProp } from './providerInternals/useAnnotationState';

// Export annotation callback types for Waveform components
export type { GetAnnotationBoxLabelFn } from './types/annotations';

// Annotation integration context (for optional annotation support)
export {
  AnnotationIntegrationContext,
  useAnnotationIntegration,
} from './AnnotationIntegrationContext';
export type { AnnotationIntegration } from './AnnotationIntegrationContext';

// How the view's drags behave: snapping, touch, and whether clips drag
export { ClipInteractionOptions } from './contexts/ClipInteractionContext';
export type { ClipInteractionOptionsProps, SnapFunction } from './contexts/ClipInteractionContext';
export { useSnapFunction } from './hooks/useSnapFunction';

// Export modifiers and plugins for drag-and-drop
export { ClipCollisionModifier } from './modifiers/ClipCollisionModifier';
export { SnapToGridModifier } from './modifiers/SnapToGridModifier';

// Export waveform-data.js utilities
export {
  loadWaveformData,
  waveformDataToPeaks,
  loadPeaksFromWaveformData,
  getWaveformDataMetadata,
} from './waveformDataLoader';
export type { WaveformDataLoadOptions } from './waveformDataLoader';
