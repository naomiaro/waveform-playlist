/**
 * Recording hooks exports
 */

export { useRecording } from './useRecording';
export { useMicrophoneAccess } from './useMicrophoneAccess';
export { useMicrophoneLevel } from './useMicrophoneLevel';
export type { UseMicrophoneLevelOptions, UseMicrophoneLevelReturn } from './useMicrophoneLevel';

export { useIntegratedRecording } from './useIntegratedRecording';
export type {
  UseIntegratedRecordingReturn,
  IntegratedRecordingOptions,
  StartRecordingOptions,
  LostTake,
} from './useIntegratedRecording';

export { useRecordingProgress } from './useRecordingProgress';
