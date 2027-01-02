/**
 * Types for the recording entry
 */

import type { RecordingProgressSource } from '@waveform-playlist/core';

export interface MicrophoneDevice {
  deviceId: string;
  label: string;
  groupId: string;
}

export interface RecordingOptions {
  /**
   * Number of channels to record (1 = mono, 2 = stereo).
   * The actual channel count is auto-detected from the microphone stream;
   * this value is used as a fallback if the stream doesn't report its channel count.
   * Default: 1 (mono)
   * Note: Sample rate is determined by the global AudioContext
   */
  channelCount?: number;

  /**
   * Samples per pixel for peak generation
   * Default: 1024
   */
  samplesPerPixel?: number;

  /**
   * Bit depth for peak values (8 or 16)
   * Default: 16
   */
  bits?: 8 | 16;
}

export interface UseRecordingReturn {
  // State
  isRecording: boolean;
  /**
   * Elapsed time and live-preview peaks of the take. Its identity is stable
   * for the life of the hook, and the hook does NOT re-render as they change
   * (once per animation frame while recording). Pass it to
   * `<WaveformRecordingPreview recordingState={{ …, progress }} />`, call
   * `progress.subscribe()`, or use `useRecordingProgress(progress)` for
   * throttled React state. After a stop, `duration` is the recorded buffer's
   * length; the next start resets both.
   */
  progress: RecordingProgressSource;
  audioBuffer: AudioBuffer | null;

  // Controls
  /** Start capturing. Resolves `true` when the capture pipeline actually
   *  started, `false` when it could not (no stream, already recording,
   *  worklet/module failure, unmounted, or no click where the browser lets no
   *  audio start without one: `error.name` is `NotAllowedError`). Callers that synchronize playback
   *  with recording should check the result before starting playback. */
  startRecording: () => Promise<boolean>;
  stopRecording: () => Promise<AudioBuffer | null>;

  // Error handling
  error: Error | null;
}

export interface UseMicrophoneAccessReturn {
  // State
  /**
   * The open microphone, `null` while none is open: before the first grant,
   * while a request is opening one (it stops the previous stream first),
   * after `stopStream()`, a failed request, an unplug, or a hide. Test
   * `stream !== null` to know whether a microphone is open (#947 removed
   * `hasPermission`, a second copy of that).
   */
  stream: MediaStream | null;
  devices: MicrophoneDevice[];
  /**
   * True when `devices` names the real microphones, with their ids and
   * labels. Browsers hide them until microphone permission is granted (the
   * list is then usually one entry with an empty `deviceId`). Chromium holding
   * the permission listed them before any stream was open (headless runs with
   * fake devices), so a picker can offer them and open only the one chosen,
   * with `requestAccess(deviceId)`; Firefox and WebKit listed them only once a
   * stream was open. Changes only when the list is read again (mount,
   * `devicechange`, a grant), and not when an enumeration fails.
   */
  hasLabels: boolean;
  isLoading: boolean;

  // Controls
  requestAccess: (deviceId?: string, audioConstraints?: MediaTrackConstraints) => Promise<void>;
  stopStream: () => void;

  // Error handling
  error: Error | null;
}
