/**
 * Hook for integrated multi-track recording: the microphone, the take, and
 * the take added to the arrangement that owns the tracks (#812).
 */

import { useState, useCallback, useEffect, useMemo, useRef } from 'react';
import { useRecordingWithTakeEnded } from './useRecording';
import { useMicrophoneAccess } from './useMicrophoneAccess';
import { useMicrophoneLevel } from './useMicrophoneLevel';
import { takeNotSaved } from './takeTarget';
import { createCurrentTake, phaseOf, type CurrentTake } from './currentTake';
import type { MicrophoneDevice } from '../types';
import {
  type AudioClip,
  type MeterSource,
  type RecordingProgressSource,
  recordedClipName,
  resolveRecordingOffsetSamples,
  withTake,
} from '@waveform-playlist/core';
import { callPastAdapter, takeRefusal, type Arrangement } from '@waveform-playlist/engine';
import {
  resumeGlobalAudioContext,
  getGlobalAudioContext,
  getGlobalContext,
} from '@waveform-playlist/playout';

export interface IntegratedRecordingOptions {
  /**
   * Current playback/cursor position in seconds.
   * Punch-in semantics (#579): the recorded clip lands exactly at this
   * position and REPLACES any existing clip content it overlaps — partial
   * overlaps are trimmed, fully-covered clips removed, spanning clips split.
   */
  currentTime?: number;

  /**
   * MediaTrackConstraints for audio recording
   * These will override the recording-optimized defaults (echo cancellation off, low latency)
   */
  audioConstraints?: MediaTrackConstraints;

  /**
   * Number of channels to record (1 = mono, 2 = stereo)
   * Default: 1 (mono)
   */
  channelCount?: number;

  /**
   * Samples per pixel for peak generation
   * Default: 1024
   */
  samplesPerPixel?: number;

  /**
   * Latency offset to skip at the start of the recording, in **seconds**.
   * Absolute replacement for the auto-computed `outputLatency + lookAhead` value
   * — use this to apply an externally-measured round-trip latency. `0` disables
   * compensation; when omitted, the auto-computed value is used. Pass the same
   * value into the preview's `recordingState.latencyOffset`
   * (`<WaveformRecordingPreview recordingState>`) so the live preview
   * matches the finalized clip. Negative or non-finite values are treated as 0.
   */
  latencyOffset?: number;
}

/** Options of one take, given to `startRecording()`. */
export interface StartRecordingOptions {
  /**
   * The take's name: the name its clip is saved with, and the header of the
   * live preview when it is passed on as `recordingState.clipName` (from
   * `recordingClipName`). Trimmed; with no name (none, or empty or only
   * whitespace) the clip is saved as `Recording` and the preview reads
   * `Recording…` (core's `recordedClipName` and `recordingPreviewName`, as in
   * `<daw-editor>`'s `startRecording(stream, { clipName })`). To translate the
   * default words, pass the translated name with each take.
   */
  clipName?: string;
}

export interface UseIntegratedRecordingReturn {
  // Recording state
  isRecording: boolean;
  isPaused: boolean;
  /**
   * The id of the track the running take will be added to: the track that was
   * selected when `startRecording()` was called, whatever is selected since.
   * `null` whenever `isRecording` is false. Use it, not the selected track,
   * for the live preview (`recordingState.trackId`).
   */
  recordingTrackId: string | null;
  /**
   * The `clipName` the running take was started with (`startRecording({
   * clipName })`), as given; `null` when it was started without one and
   * whenever `isRecording` is false. Pass it to the live preview as
   * `recordingState.clipName`, so its header shows the take's name, which the
   * clip is saved with (with no name the header reads `Recording…` and the
   * clip is saved as `Recording`).
   */
  recordingClipName: string | null;
  /**
   * Live microphone levels (`useMicrophoneLevel`'s `meter`). The hook does not
   * re-render as they change: pass it to `<SegmentedVUMeter meter={meter} />`
   * or read it with `meter.subscribe()` / `useMeterLevels(meter)`.
   */
  meter: MeterSource;
  /**
   * Elapsed time and live-preview peaks of the take (`useRecording`'s
   * `progress`). The hook does not re-render as they change: pass it to
   * `<WaveformRecordingPreview recordingState={{ …, progress }} />` or read it with
   * `progress.subscribe()` / `useRecordingProgress(progress)`.
   */
  progress: RecordingProgressSource;
  error: Error | null;

  // Microphone state
  /** `useMicrophoneAccess`'s `stream`: the open microphone, `null` while none
   *  is open. A microphone is open when `stream !== null`. */
  stream: MediaStream | null;
  devices: MicrophoneDevice[];
  /** `useMicrophoneAccess`'s `hasLabels`: `devices` names the real
   *  microphones, so a picker can offer them before one is open and open only
   *  the one chosen, with `changeDevice(id)`. */
  hasLabels: boolean;
  /**
   * The id of the microphone that is open: the device the stream's track
   * reports (`getSettings().deviceId`), `null` while no stream is open (also
   * while a request is opening one: it closes the open stream first). It is
   * read from the stream, so it names the microphone that records; a picker
   * shows it only when `devices` holds it. For a stream opened without an id
   * (`requestMicAccess()`), Chromium reported `'default'`, the id of its list's
   * default entry, and Firefox and WebKit the device's own id (headless runs
   * with fake devices).
   */
  selectedDevice: string | null;

  // Recording controls
  /** Start capturing on the selected track. Resolves `true` when the capture
   *  pipeline actually started — callers that synchronize playback with
   *  recording (overdub) should check this before starting playback.
   *  Resolves `false` and sets `error`, recording nothing, when no track is
   *  selected, before the playlist's first ready (`arrangement.canPlay`,
   *  #1203), when the arrangement holds no track of the selected id, for a
   *  MIDI track, and for a track that holds a clip whose audio is not loaded
   *  (still loading, failed to load, or a clip that cannot be made from it).
   *  `options.clipName` names the take (`StartRecordingOptions`). */
  startRecording: (options?: StartRecordingOptions) => Promise<boolean>;
  /** Stop the take and add it to the track it was started on, with one
   *  `arrangement.updateTrack()`: one undo step. Resolves when the take is on
   *  its track (or was refused, with `error` set); it never rejects. A take
   *  that is still starting is cancelled: `startRecording()` resolves `false`,
   *  with no `error`.
   *
   *  The playlist's Stop, Escape and `stop()` end the take too: while it runs it
   *  is in `arrangement.takes` (#1294).
   *
   *  A take that ends without this call is added the same way: when the
   *  microphone is unplugged (`error` then says so), and when the component
   *  using the hook unmounts or is hidden mid-take. */
  stopRecording: () => Promise<void>;
  /** Pause the take only; playback goes on. The playlist's Pause and `pause()`
   *  pause both. A take that is still starting starts paused. */
  pauseRecording: () => void;
  /** Go on with the take only, after a pause. */
  resumeRecording: () => void;
  requestMicAccess: () => Promise<void>;
  changeDevice: (deviceId: string) => Promise<void>;
}

/**
 * @param arrangement the owner of the tracks (`useCreateArrangement` from
 *   `@waveform-playlist/browser`). The hook reads its tracks when a take starts
 *   and ends and keeps no copy of them.
 * @param selectedTrackId the track the next take is recorded onto
 */
export function useIntegratedRecording(
  arrangement: Arrangement,
  selectedTrackId: string | null,
  options: IntegratedRecordingOptions = {}
): UseIntegratedRecordingReturn {
  const { currentTime = 0, audioConstraints, latencyOffset, ...recordingOptions } = options;

  // True once this hook has resumed the audio context. Nothing draws it, so
  // it is a ref: as state it gave startRecording a new identity.
  const audioResumedRef = useRef(false);
  const [hookError, setHookError] = useState<Error | null>(null);

  // The take from startRecording() until it is saved or dropped, null
  // otherwise: one take at a time. A start that finds another one here (or
  // none) after an await is stale: an effect cleanup (a hide, Fast Refresh,
  // StrictMode's) or a stop dropped it, and it writes nothing more (#947).
  const takeRef = useRef<CurrentTake | null>(null);
  // Cleared when a take ends, although the hook returns it only while
  // `isRecording`: a start inside a transition writes the new id in a render
  // that comes after the one where `isRecording` turns true, and the last
  // take's id would be shown between the two (#1030). The same for the name.
  const [recordingTrackId, setRecordingTrackId] = useState<string | null>(null);
  const [recordingClipName, setRecordingClipName] = useState<string | null>(null);
  // Keep selectedTrackId and currentTime in refs for use in callbacks.
  // Avoids stale closures and keeps the callbacks from being recreated when
  // either changes (currentTime is the resting position: it changes on seek,
  // pause and stop, not while playing).
  const selectedTrackIdRef = useRef(selectedTrackId);
  selectedTrackIdRef.current = selectedTrackId;
  const currentTimeRef = useRef(currentTime);
  currentTimeRef.current = currentTime;
  // The app usually writes the constraints inline, a new object each render.
  const audioConstraintsRef = useRef(audioConstraints);
  audioConstraintsRef.current = audioConstraints;

  // Assigned below, where finishTake is made; useRecording reads it when a
  // take ends by itself.
  const finishTakeRef = useRef<(take: CurrentTake | null, buffer: AudioBuffer | null) => void>(
    () => {}
  );
  const cancelStartRef = useRef<() => void>(() => {});

  // Microphone access
  const { stream, devices, hasLabels, requestAccess, error: micError } = useMicrophoneAccess();
  // The microphone that is open, read from its owner (#945). The hook keeps
  // no choice of its own: one it kept named another device than the open one
  // (the first of the list, a changeDevice that failed).
  const selectedDevice = useMemo(() => openDeviceId(stream), [stream]);

  // Microphone level (for VU meter)
  const {
    meter,
    resetPeak,
    error: meterError,
  } = useMicrophoneLevel(stream, {
    channelCount: recordingOptions.channelCount,
  });

  // Recording
  const {
    isRecording,
    isPaused,
    progress,
    startRecording: startRec,
    stopRecording: stopRec,
    pauseRecording: pauseRec,
    resumeRecording: resumeRec,
    error: recError,
  } = useRecordingWithTakeEnded(stream, recordingOptions, {
    // The take ended without our stopRecording(): keep it (#822).
    onTakeEnded: (buffer) => finishTakeRef.current(takeRef.current, buffer),
    onTakeEnding: () => takeRef.current?.publishPhase('stopping'),
    cancelStartRef,
  });
  // The start below can wait on the audio context first. It then calls the
  // startRec of the latest render: the one it closed over may hold a stream
  // that a cleanup has stopped meanwhile (a hide and a reveal).
  const startRecRef = useRef(startRec);
  startRecRef.current = startRec;

  // Let go of a take there is nothing to save of: its start failed or was cancelled.
  const dropTake = useCallback((current: CurrentTake) => {
    if (takeRef.current !== current) return;
    takeRef.current = null;
    setRecordingTrackId(null);
    setRecordingClipName(null);
    current.publishPhase('stopping');
    current.remove();
  }, []);

  // A cleanup drops a take that is still starting. One that is running is
  // saved: useRecording's cleanup hands it over (onTakeEnded).
  useEffect(
    () => () => {
      const current = takeRef.current;
      if (current && phaseOf(current) === 'starting') dropTake(current);
    },
    [dropTake]
  );

  // The end of a take, however often it is asked for.
  const endTake = useCallback(
    (current: CurrentTake): Promise<void> => {
      if (current.ended) return current.ended;
      const save = async () => {
        current.publishPhase('stopping');
        let buffer: AudioBuffer | null = null;
        try {
          buffer = await stopRec();
        } catch (err) {
          setHookError(err instanceof Error ? err : new Error(String(err)));
        }
        finishTakeRef.current(current, buffer);
      };
      if (phaseOf(current) === 'starting') {
        // Not waiting for the start to settle, which it may never do (#1052).
        current.ended = Promise.resolve();
        cancelStartRef.current();
        dropTake(current);
      } else {
        current.ended = save();
      }
      return current.ended;
    },
    [stopRec, dropTake]
  );

  const pauseTake = useCallback(
    (current: CurrentTake) => {
      if (phaseOf(current) === 'starting') current.pauseWanted = true;
      if (phaseOf(current) !== 'recording') return;
      pauseRec();
      current.publishPhase('paused');
    },
    [pauseRec]
  );
  const resumeTake = useCallback(
    (current: CurrentTake) => {
      current.pauseWanted = false;
      if (phaseOf(current) !== 'paused') return;
      resumeRec();
      current.publishPhase('recording');
    },
    [resumeRec]
  );

  // Start recording handler. Reads selectedTrackId from its ref, and the
  // tracks from the arrangement as they are now: a track the app added in the
  // same handler is there (arrangement.addTrack is synchronous).
  const startRecording = useCallback(
    async (take?: StartRecordingOptions): Promise<boolean> => {
      // A take is running or starting: starting again must not re-capture its
      // track or its start position (useRecording would refuse further down,
      // after both had been overwritten).
      if (takeRef.current) return false;
      const trackId = selectedTrackIdRef.current;
      if (!trackId) {
        setHookError(
          new Error('Cannot start recording: no track selected. Select or create a track first.')
        );
        return false;
      }
      // Refuse before anything is captured: a track that is not there, a MIDI
      // track (#756), a track holding a clip whose audio is not loaded.
      const refusal = takeRefusal(arrangement, trackId);
      if (refusal) {
        setHookError(refusal);
        return false;
      }

      const clipName = take?.clipName ?? null;
      const current = createCurrentTake(trackId, clipName, {
        pause: pauseTake,
        resume: resumeTake,
        stop: endTake,
      });
      const isStale = () => takeRef.current !== current;
      takeRef.current = current;
      current.remove = arrangement.addTake(current.take);
      if (isStale()) {
        // An arrangement subscriber stopped it while it was being added.
        current.remove();
        return false;
      }
      try {
        setHookError(null);
        // Resume audio context if needed
        if (!audioResumedRef.current) {
          await resumeGlobalAudioContext();
          audioResumedRef.current = true;
        }
        if (isStale()) return false;

        // Capture timeline position NOW — before recording starts.
        // The position at stop time would be wrong: the caller may pass a new
        // `currentTime` (a pause) while the take is running.
        current.startTime = currentTimeRef.current;
        setRecordingTrackId(trackId);
        setRecordingClipName(clipName);

        const started = await startRecRef.current();
        if (isStale()) return false;
        if (!started) {
          dropTake(current);
          return false;
        }
        // The take runs from here, a render before `isRecording` says so.
        isRecordingRef.current = true;
        // The capture first: a listener of the phase may pause or stop it.
        if (current.pauseWanted) pauseRec();
        current.publishPhase(current.pauseWanted ? 'paused' : 'recording');
        return true;
      } catch (err) {
        if (isStale()) return false;
        setHookError(err instanceof Error ? err : new Error(String(err)));
        dropTake(current);
        return false;
      }
    },
    [arrangement, pauseTake, resumeTake, endTake, dropTake, pauseRec]
  );

  // Add a finished take to the track it was started on.
  const saveTake = useCallback(
    ({ trackId, clipName, startTime }: CurrentTake, buffer: AudioBuffer) => {
      // Read from the arrangement now, after the stop handshake (which can
      // take more than a second): an edit made meanwhile is in its tracks.
      const target = arrangement.getTracks().find((t) => t.id === trackId);
      if (!target) {
        const err = new Error(
          `Recording completed but track "${trackId}" no longer exists. The recorded audio could not be saved.`
        );
        console.warn(`[waveform-playlist] ${err.message}`);
        setHookError(err);
        return;
      }

      // Use the start time captured when the take began, not the current `currentTime`.
      // Punch-in replace (#579): the take lands exactly here; overlapped
      // content is carved out below when the clip list is assembled.
      // On a whole sample of the take's buffer, in seconds.
      const start = Math.floor(startTime * buffer.sampleRate) / buffer.sampleRate;

      // Latency compensation: an explicit latencyOffset (seconds) replaces the
      // auto-computed outputLatency + lookAhead window. Shared resolver with the
      // live preview (`WaveformRecordingPreview`) — keep both using the same value so
      // trim widths match.
      const audioContext = getGlobalAudioContext();
      const outputLatency = audioContext.outputLatency ?? 0;
      const toneContext = getGlobalContext();
      const lookAhead = toneContext.lookAhead ?? 0;
      const latencyOffsetSamples = resolveRecordingOffsetSamples({
        overrideSeconds: latencyOffset,
        outputLatency,
        lookAhead,
        sampleRate: buffer.sampleRate,
      });

      // Guard: very short recordings (< latency compensation) would produce negative duration
      const effectiveDuration = Math.max(0, buffer.length - latencyOffsetSamples);
      if (effectiveDuration === 0) {
        console.warn(
          '[waveform-playlist] Recording too short for latency compensation — discarding'
        );
        setHookError(new Error('Recording was too short to save. Try recording for longer.'));
        return;
      }

      // Create new clip from recording
      const newClip: AudioClip = {
        id: `clip-${Date.now()}`,
        audioBuffer: buffer,
        // Seconds: the counts below are samples of the take's own buffer.
        start,
        duration: effectiveDuration / buffer.sampleRate,
        offset: latencyOffsetSamples / buffer.sampleRate,
        sourceDuration: buffer.length / buffer.sampleRate,
        gain: 1.0,
        name: recordedClipName(clipName),
      };

      // One edit, one undo step: the take, and the carve of what it overlaps
      // (`target` is current: nothing since it was read can change the
      // arrangement). The loading tails the carve dropped are reported with
      // the change, as removed clips (#1067).
      try {
        const { track, removedClips } = withTake(target, newClip, arrangement.getTracks());
        // A take the playout adapter threw on is saved: the provider reports the
        // adapter's error (`onAdapterError`), as `<daw-editor>` does.
        callPastAdapter(arrangement, () =>
          arrangement.updateTrack(trackId, track, { removedClips })
        );
      } catch (err) {
        // The arrangement refused the track (its kind changed during the take,
        // or its clips would overlap: #859).
        const notSaved = takeNotSaved(trackId, err);
        console.warn(`[waveform-playlist] ${notSaved.message}`);
        setHookError(notSaved);
      }
    },
    [arrangement, latencyOffset]
  );
  // Called once per take that ends by whichever saw it end: endTake above, or
  // useRecording when the take ended by itself. Synchronous, so an effect
  // cleanup can call it. A Stop pressed while an unplug is being handled
  // receives the same buffer, and finds the take finished.
  finishTakeRef.current = (current, buffer) => {
    if (!current || takeRef.current !== current) return;
    takeRef.current = null;
    setRecordingTrackId(null);
    setRecordingClipName(null);
    try {
      // The track the take was started on, not the one selected now (#756).
      // Null: nothing was captured, and nothing is added.
      if (buffer) saveTake(current, buffer);
    } finally {
      // After it is on its track: what it replaced has been muted until here.
      current.publishPhase('stopping');
      current.remove();
    }
  };

  const stopRecording = useCallback(
    (): Promise<void> => (takeRef.current ? endTake(takeRef.current) : Promise.resolve()),
    [endTake]
  );
  const pauseRecording = useCallback(() => {
    if (takeRef.current) pauseTake(takeRef.current);
  }, [pauseTake]);
  const resumeRecording = useCallback(() => {
    if (takeRef.current) resumeTake(takeRef.current);
  }, [resumeTake]);

  // Mirror isRecording for the device-switch guards below — reading the
  // state directly would churn the callbacks every recording toggle.
  const isRecordingRef = useRef(isRecording);
  isRecordingRef.current = isRecording;

  // Request microphone access
  const requestMicAccess = useCallback(async () => {
    // requestAccess stops the current stream's tracks, and track.stop() fires
    // no 'ended' event — the recording's source is never rewired, so the rest
    // of the take silently records silence. Refuse while recording.
    if (isRecordingRef.current) {
      setHookError(new Error('Cannot request microphone access while recording. Stop first.'));
      return;
    }
    try {
      setHookError(null);
      // This opens the default device (or the one audioConstraints names),
      // whatever was chosen before; selectedDevice then names it. A specific
      // microphone is opened with changeDevice(), by exact id (maintainer,
      // #944). The hook opens a microphone only when the app asks, never by
      // itself: an unplugged one ends its stream, useMicrophoneAccess clears
      // it, and the app asks again.
      await requestAccess(undefined, audioConstraintsRef.current);
      await resumeGlobalAudioContext();
      audioResumedRef.current = true;
    } catch (err) {
      setHookError(err instanceof Error ? err : new Error(String(err)));
    }
  }, [requestAccess]);

  // Change device
  const changeDevice = useCallback(
    async (deviceId: string) => {
      // Same silent-silence hazard as requestMicAccess above.
      if (isRecordingRef.current) {
        setHookError(new Error('Cannot switch microphone while recording. Stop first.'));
        return;
      }
      try {
        setHookError(null);
        resetPeak();
        await requestAccess(deviceId, audioConstraintsRef.current);
        await resumeGlobalAudioContext();
        audioResumedRef.current = true;
      } catch (err) {
        setHookError(err instanceof Error ? err : new Error(String(err)));
      }
    },
    [requestAccess, resetPeak]
  );

  return {
    // Recording state
    isRecording,
    isPaused,
    // Only while a take is running: a take can also end without our
    // stopRecording (the microphone is unplugged and useRecording stops itself).
    recordingTrackId: isRecording ? recordingTrackId : null,
    recordingClipName: isRecording ? recordingClipName : null,
    meter,
    progress,
    error: hookError || micError || meterError || recError,

    // Microphone state
    stream,
    devices,
    hasLabels,
    selectedDevice,

    // Recording controls
    startRecording,
    stopRecording,
    pauseRecording,
    resumeRecording,
    requestMicAccess,
    changeDevice,
  };
}

/** The device the stream's microphone track reports; `null` without one. */
function openDeviceId(stream: MediaStream | null): string | null {
  const track = stream?.getAudioTracks()[0];
  // getSettings is missing in very old browsers; an empty id names nothing.
  return track?.getSettings?.().deviceId || null;
}
