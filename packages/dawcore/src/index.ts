import './elements/daw-annotation';
import './elements/daw-annotation-track';
import './elements/daw-annotation-list';
import './elements/daw-clip';
import './elements/daw-track';
import './elements/daw-track-name';
import './elements/daw-remove-track-button';
import './elements/daw-move-track-button';
import './elements/daw-track-grip';
import './elements/daw-waveform';
import './elements/daw-piano-roll';
import './elements/daw-playhead';
import './elements/daw-transport';
import './elements/daw-play-button';
import './elements/daw-pause-button';
import './elements/daw-stop-button';
import './elements/daw-editor';
import './elements/daw-ruler';
import './elements/daw-grid';
import './elements/daw-selection';
import './elements/daw-track-controls';
import './elements/daw-mute-button';
import './elements/daw-solo-button';
import './elements/daw-volume-slider';
import './elements/daw-pan-slider';
import './elements/daw-record-button';
import './elements/daw-keyboard-shortcuts';
import './elements/daw-spectrogram';
import './elements/daw-time-display';
import './elements/daw-time-format';
import './elements/daw-player';

export { DawAnnotationElement } from './elements/daw-annotation';
export { DawAnnotationTrackElement } from './elements/daw-annotation-track';
export { DawAnnotationListElement } from './elements/daw-annotation-list';
export { DawClipElement } from './elements/daw-clip';
export { DawTrackElement } from './elements/daw-track';
export { DawWaveformElement } from './elements/daw-waveform';
export type { WaveformSegment } from './elements/daw-waveform';
export { DawPianoRollElement } from './elements/daw-piano-roll';
export { DawPlayheadElement } from './elements/daw-playhead';
export { DawTransportElement } from './elements/daw-transport';
export { DawTransportButton } from './elements/daw-transport-button';
export { DawPlayButtonElement } from './elements/daw-play-button';
export { DawPauseButtonElement } from './elements/daw-pause-button';
export { DawStopButtonElement } from './elements/daw-stop-button';
export { DawEditorElement } from './elements/daw-editor';
export { DawRulerElement } from './elements/daw-ruler';
export { DawGridElement } from './elements/daw-grid';
export { DawSelectionElement } from './elements/daw-selection';
export { DawTrackControlsElement } from './elements/daw-track-controls';
export { DawMuteButtonElement } from './elements/daw-mute-button';
export { DawSoloButtonElement } from './elements/daw-solo-button';
export { DawVolumeSliderElement } from './elements/daw-volume-slider';
export { DawPanSliderElement } from './elements/daw-pan-slider';
export { DawTrackNameElement } from './elements/daw-track-name';
export { DawRemoveTrackButtonElement } from './elements/daw-remove-track-button';
export { DawMoveTrackButtonElement } from './elements/daw-move-track-button';
export { DawTrackGripElement } from './elements/daw-track-grip';
export { DawRecordButtonElement } from './elements/daw-record-button';
export { DawKeyboardShortcutsElement } from './elements/daw-keyboard-shortcuts';
export { DawSpectrogramElement } from './elements/daw-spectrogram';
export { DawTimeDisplayElement } from './elements/daw-time-display';
export { DawTimeFormatElement } from './elements/daw-time-format';
export { DawPlayerElement } from './elements/daw-player';
export { SpectrogramController } from './controllers/spectrogram-controller';
export type {
  PlaybackShortcutMap,
  SplittingShortcutMap,
  UndoShortcutMap,
} from './elements/daw-keyboard-shortcuts';

export { AudioResumeController } from './controllers/audio-resume-controller';
export { ANNOTATION_LANE_HEIGHT } from './controllers/annotation-controller';
export { RecordingController } from './controllers/recording-controller';
export type { RecordingOptions, RecordingSession } from './controllers/recording-controller';
export { PlaybackAnimationController } from './controllers/playback-animation-controller';
export type {
  PlayheadLike,
  PlaybackAnimationOptions,
} from './controllers/playback-animation-controller';
export {
  TIME_DISPLAY_FORMATS,
  isTimeDisplayFormat,
  formatDisplayTime,
  parseDisplayTime,
} from './utils/time-display-format';
export type { TimeDisplayFormat } from './utils/time-display-format';
export {
  resolveTransportTarget,
  targetSupports,
  warnOnce,
  warnUnsupportedOnce,
} from './utils/transport-capability';

export type {
  TrackDescriptor,
  TrackWithId,
  ClipDescriptor,
  DomClipDescriptor,
  DropClipDescriptor,
  TrackRenderMode,
  TrackConfig,
  UpdateTrackOptions,
  ClipConfig,
  EditorCallOptions,
} from './types';
export { isDomClip } from './types';
export type { DawTrackControlStrings } from './elements/track-control-strings';
export type { PointerEngineContract } from './interactions/pointer-handler';
export { ClipPointerHandler } from './interactions/clip-pointer-handler';
export type { ClipPointerHost, ClipEngineContract } from './interactions/clip-pointer-handler';
export { splitAtPlayhead } from './interactions/split-handler';
export type { SplitHost, SplitEngineContract } from './interactions/split-handler';

export type {
  DawEventMap,
  DawEvent,
  DawSelectionDetail,
  DawSeekDetail,
  DawTrackSelectDetail,
  DawTrackConnectedDetail,
  DawTrackIdDetail,
  DawTrackUpdateDetail,
  DawTrackErrorDetail,
  DawFilesLoadErrorDetail,
  DawErrorDetail,
  DawTrackRemoveDetail,
  DawRecordingStartDetail,
  DawRecordingCompleteDetail,
  DawRecordingClipAddDetail,
  DawRecordingErrorDetail,
  DawClipConnectedDetail,
  DawClipUpdateDetail,
  DawClipIdDetail,
  DawClipErrorDetail,
  DawClipMoveDetail,
  DawClipTrimDetail,
  DawClipSplitDetail,
  DawEffectAddDetail,
  DawEffectRemoveDetail,
  DawEffectChangeDetail,
  DawEffectBypassDetail,
  DawEffectReorderDetail,
  DawEffectErrorDetail,
  DawAnnotationConnectedDetail,
  DawAnnotationUpdateDetail,
  DawAnnotationSelectDetail,
  DawAnnotationTrackConnectedDetail,
  DawTimeUpdateDetail,
  DawTimeFormatChangeDetail,
  LoadFilesResult,
} from './events';

// Effects. The registry (registerEffect, prepareEffect, …) and the definition
// types live in @waveform-playlist/core, shared with the React hooks.
export type { EffectState, SerializedEffectEntry } from './effects/types';
export type { ExportOptions, ExportAudioHost } from './interactions/export-audio';
