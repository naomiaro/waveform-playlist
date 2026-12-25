/**
 * @waveform-playlist/recording
 *
 * Audio recording support using AudioWorklet for waveform-playlist
 */

// Hooks
export {
  useRecording,
  useMicrophoneAccess,
  useMicrophoneLevel,
  useIntegratedRecording,
  useRecordingProgress,
} from './hooks';
export type {
  UseMicrophoneLevelOptions,
  UseMicrophoneLevelReturn,
  UseIntegratedRecordingReturn,
  IntegratedRecordingOptions,
  StartRecordingOptions,
  LostTake,
} from './hooks';

// Types
export type {
  MicrophoneDevice,
  RecordingOptions,
  UseRecordingReturn,
  UseMicrophoneAccessReturn,
} from './types';
