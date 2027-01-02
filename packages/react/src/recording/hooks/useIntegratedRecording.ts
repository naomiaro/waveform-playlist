/**
 * Hook for integrated multi-track recording: the microphone, the take, and
 * the take added to the arrangement that owns the tracks (#812).
 */

import type { TrackId } from '@waveform-playlist/core';
import { useState, useCallback, useEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import { MICROPHONE_LOST, useRecordingWithTakeEnded } from './useRecording';
import { useMicrophoneAccess } from './useMicrophoneAccess';
import { useMicrophoneLevel } from './useMicrophoneLevel';
import { createCurrentTake, phaseOf, type CurrentTake } from './currentTake';
import type { MicrophoneDevice } from '../types';
import {
  type AudioClip,
  type MeterSource,
  type RecordingProgressSource,
  recordedClipName,
  latencySamples,
  microphoneRefusal,
  needsResume,
  withTake,
  createClipId,
} from '@waveform-playlist/core';
import {
  announceFailure,
  callPastAdapter,
  playbackSampleRate,
  playbackSamplesPerPixel,
  takeSkip,
  takeNotSaved,
  takePosition,
  takeRefusal,
  type Arrangement,
  type RecordingTake,
} from '@waveform-playlist/engine';
import { resumeGlobalAudioContext, getGlobalContext } from '@waveform-playlist/playout';

export interface IntegratedRecordingOptions {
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
   * Samples per pixel the preview's peaks are cut at while no provider plays
   * the arrangement: under `WebAudioProvider` they follow its zoom.
   * Default: 1024
   */
  samplesPerPixel?: number;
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

/** A recorded take that is on no track: its audio, for the app to keep. */
export interface LostTake {
  /** The track it was recorded onto. */
  readonly trackId: TrackId;
  readonly audioBuffer: AudioBuffer;
  /** Where the take starts on the timeline, in seconds. */
  readonly start: number;
  /** How much of `audioBuffer` is the take, in seconds. */
  readonly duration: number;
  /** Where in `audioBuffer` the take starts (the latency skipped), in seconds. */
  readonly offset: number;
}

export interface UseIntegratedRecordingReturn {
  // Recording state
  isRecording: boolean;
  /**
   * The id of the track the running take will be added to: the track that was
   * selected when `startRecording()` was called, whatever is selected since.
   * `null` whenever `isRecording` is false, and once the hook is given another
   * arrangement (the take is then being saved into its own). Use it, not the
   * selected track, for the live preview (`recordingState.trackId`).
   */
  recordingTrackId: TrackId | null;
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
   * Where the running take begins on the timeline, in samples at the
   * provider's rate: the place its clip gets. `null` whenever `isRecording` is
   * false, and once the hook is given another arrangement. Pass it to the live
   * preview as `recordingState.startSample`. It is read as the capture begins,
   * so it is right also when playback started before that.
   */
  recordingStartSample: number | null;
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
  /**
   * The last take that was recorded and could not be put on its track, with
   * its audio; `error` says why, and is set with it. An Undo, a Redo or an
   * abort took the track away and it was not back when the take ended, or the
   * arrangement refused it. `null` otherwise, and once the next take starts.
   */
  lostTake: LostTake | null;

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
   *
   *  The clip lands where the playlist's cursor is as the capture begins, read
   *  from the player of the arrangement, and REPLACES the clip content it
   *  overlaps: partial overlaps are trimmed, fully-covered clips removed,
   *  spanning clips split (#579).
   *
   *  A take starts at rest: while the playlist plays it is refused, and
   *  playback goes on. From a pause it starts at the cursor.
   *
   *  Resolves `false` and sets `error`, recording nothing, when no track is
   *  selected, before the playlist's first ready (`arrangement.canPlay`,
   *  #1203), while the playlist plays, when the arrangement holds no track of
   *  the selected id, for a MIDI track, and for a track that holds a clip whose
   *  audio is not loaded (still loading, failed to load, or a clip that cannot
   *  be made from it); then, when no microphone is open or the open one has
   *  ended; and last, where the browser lets no audio start without a click
   *  (`error.name` is `NotAllowedError`, with `stream` open): that take is over,
   *  and the next start asks again.
   *  `options.clipName` names the take (`StartRecordingOptions`). */
  startRecording: (options?: StartRecordingOptions) => Promise<boolean>;
  /** Stop the take and add it to the track it was started on, with one
   *  `arrangement.updateTrack()`: one undo step. Resolves when the take is on
   *  its track (or was refused, with `error` set); it never rejects. A take
   *  that is still starting is cancelled: `startRecording()` resolves `false`,
   *  with no `error`.
   *
   *  A take cannot be paused. Whatever pauses or stops playback ends it (Space,
   *  Stop, Escape, `pause()`, `stop()`), and the end of the take
   *  stops the playback that runs with it, whatever ended it: while it runs it
   *  is in `arrangement.takes` (#1294).
   *
   *  A take that ends without this call is added the same way: when the
   *  microphone is unplugged (`error` then says so), and when the component
   *  using the hook unmounts or is hidden mid-take. */
  stopRecording: () => Promise<void>;
  /** Open the default microphone. Where the browser does not let audio start yet
   *  (no click) it returns with the microphone open and no `error`:
   *  `startRecording()` reports that. */
  requestMicAccess: () => Promise<void>;
  /** Open this microphone in place of the one that is open; with audio that may
   *  not start yet as `requestMicAccess()`. */
  changeDevice: (deviceId: string) => Promise<void>;
}

/**
 * @param arrangement the owner of the tracks (`useCreateArrangement` from
 *   `@dawcore/react`). The hook reads its tracks when a take starts
 *   and ends and keeps no copy of them. A take is saved into the arrangement it
 *   was started on; when the hook is given another one, the take ends.
 * @param selectedTrackId the track the next take is recorded onto
 */
export function useIntegratedRecording(
  arrangement: Arrangement,
  selectedTrackId: TrackId | null,
  options: IntegratedRecordingOptions = {}
): UseIntegratedRecordingReturn {
  const { audioConstraints, ...recordingOptions } = options;

  const [hookError, setHookError] = useState<HookError | null>(null);
  const [lostTake, setLostTake] = useState<LostTake | null>(null);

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
  /** In seconds. */
  const [recordingStart, setRecordingStart] = useState<number | null>(null);
  // In a ref for the callbacks, which are not made again when it changes.
  const selectedTrackIdRef = useRef(selectedTrackId);
  selectedTrackIdRef.current = selectedTrackId;
  const streamRef = useRef<MediaStream | null>(null);
  // The app usually writes the constraints inline, a new object each render.
  const audioConstraintsRef = useRef(audioConstraints);
  audioConstraintsRef.current = audioConstraints;

  // Assigned below, where finishTake is made; useRecording reads it when a
  // take ends by itself.
  const finishTakeRef = useRef<(take: CurrentTake | null, buffer: AudioBuffer | null) => void>(
    () => {}
  );
  const cancelStartRef = useRef<() => void>(() => {});
  /** The `recError` that was announced with its take already. */
  const lostErrorRef = useRef<Error | null>(null);

  // Microphone access
  const { stream, devices, hasLabels, requestAccess, error: micError } = useMicrophoneAccess();
  streamRef.current = stream;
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
    progress,
    startRecording: startRec,
    stopRecording: stopRec,
    error: recError,
  } = useRecordingWithTakeEnded(stream, recordingOptions, {
    onTakeAudio: (captureStart) => {
      const current = takeRef.current;
      if (!current) return;
      current.captureStart = captureStart;
      // It has to be read while playback runs: saveTake comes after it.
      takeSkip(current.arrangement, current.take);
    },
    viewSampleRate: () => {
      const current = takeRef.current;
      return current && playbackSampleRate(current.arrangement);
    },
    viewSamplesPerPixel: () => {
      const current = takeRef.current;
      return current && playbackSamplesPerPixel(current.arrangement);
    },
    onTakeStarted: () => {
      const current = takeRef.current;
      if (!current) return;
      // Now, not when the take was asked for: an overdub's playback may have
      // begun while the capture was starting.
      // On one whole sample for the preview and the clip.
      const rate = drawingRate(current.arrangement);
      current.start = Math.floor(takePosition(current.arrangement) * rate) / rate;
      setRecordingStart(current.start);
      current.publishPhase('recording');
    },
    // The take ended without our stopRecording(): keep it (#822).
    onTakeEnded: (buffer) => finishTakeRef.current(takeRef.current, buffer),
    onTakeLost: (error) => {
      // What was refused during the take would hide why it is lost.
      setHookError(null);
      lostErrorRef.current = error;
      const take = takeRef.current?.take;
      // By the editor that plays now, also of a take of the arrangement before.
      announceFailure(arrangement, { what: 'recording', error, take });
    },
    onTakeEnding: () => takeRef.current?.publishPhase('stopping'),
    cancelStartRef,
  });
  // The provider's rate can change during a take (an adapter swapped). Read again
  // with each frame of the take; this renders only when it is another one.
  const readRate = () => (recordingStart === null ? null : drawingRate(arrangement));
  const rate = useSyncExternalStore(progress.subscribe, readRate, readRate);
  const recordingStartSample =
    recordingStart === null || rate === null ? null : Math.round(recordingStart * rate);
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
    setRecordingStart(null);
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
      // One that ended without a stop (an unplug, a failed start) has nothing
      // left to end, and a later take is not its to stop.
      if (takeRef.current !== current) current.ended ??= Promise.resolve();
      if (current.ended) return current.ended;
      const save = async () => {
        current.publishPhase('stopping');
        let buffer: AudioBuffer | null = null;
        try {
          buffer = await stopRec();
        } catch (err) {
          setHookError(aboutTake(err, current.take));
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

  // Start recording handler. Reads selectedTrackId from its ref, and the
  // tracks from the arrangement as they are now: a track the app added in the
  // same handler is there (arrangement.addTrack is synchronous).
  const startRecording = useCallback(
    async (take?: StartRecordingOptions): Promise<boolean> => {
      // A take is running or starting: starting again must not re-capture its
      // track or its start position (useRecording would refuse further down,
      // after both had been overwritten).
      if (takeRef.current) return false;
      // Refuse before anything is captured: no track, one that is not there, a
      // MIDI track (#756), a track holding a clip whose audio is not loaded.
      const trackId = selectedTrackIdRef.current;
      // Then no microphone, or one that has ended.
      const refusal = takeRefusal(arrangement, trackId) ?? microphoneRefusal(streamRef.current);
      if (trackId === null || refusal) {
        // Said now: what the app does next in this task (another start, another
        // arrangement) would take the place of an error that waits for a render.
        if (refusal) announceFailure(arrangement, { what: 'recording', error: refusal });
        setHookError(refusal && { what: null, error: refusal });
        return false;
      }

      const clipName = take?.clipName ?? null;
      const current = createCurrentTake(
        {
          arrangement,
          trackId,
          trackName: arrangement.getTracks().find((t) => t.id === trackId)?.name ?? '',
          clipName,
        },
        endTake
      );
      const isStale = () => takeRef.current !== current;
      takeRef.current = current;
      try {
        current.remove = arrangement.addTake(current.take);
        if (isStale()) {
          // An arrangement subscriber stopped it while it was being added.
          current.remove();
          return false;
        }
        setHookError(null);
        setLostTake(null);
        // Here as well as in useRecording: `error` puts this hook's own first, and
        // one of the meter would hide a refusal that came from there. No await for
        // one that runs: useRecording checks the microphone in the task of the press,
        // and says of one stopped after it that it changed during the start.
        if (needsResume(getGlobalContext())) await resumeGlobalAudioContext();
        if (isStale()) return false;

        setRecordingTrackId(trackId);
        setRecordingClipName(clipName);

        const started = await startRecRef.current();
        if (isStale()) return false;
        if (!started) {
          dropTake(current);
          return false;
        }
        return true;
      } catch (err) {
        if (isStale()) return false;
        setHookError(aboutTake(err, current.take));
        dropTake(current);
        return false;
      }
    },
    [arrangement, endTake, dropTake]
  );

  // Add a finished take to the track it was started on.
  const saveTake = useCallback(
    (
      { arrangement, trackId, trackName, clipName, start, take }: CurrentTake,
      buffer: AudioBuffer
    ) => {
      // Read from the arrangement now, after the stop handshake (which can
      // take more than a second): an edit made meanwhile is in its tracks.
      const target = arrangement.getTracks().find((t) => t.id === trackId);

      // What was captured before the playback began (a count-in), and how late
      // the playback is heard: kept in the audio, before the clip's offset. The
      // live preview (`WaveformRecordingPreview`) reads it from the same place.
      const skippedSamples = latencySamples(takeSkip(arrangement, take), buffer.sampleRate);

      // A take shorter than that, or stopped during its count-in, has nothing to show.
      const effectiveDuration = Math.max(0, buffer.length - skippedSamples);
      if (effectiveDuration === 0) {
        console.warn(
          '[waveform-playlist] The recording ended before anything played was heard — discarding'
        );
        setHookError(
          aboutTake(new Error('Recording was too short to save. Try recording for longer.'), take)
        );
        return;
      }

      const recorded = {
        audioBuffer: buffer,
        // Punch-in replace (#579): the take lands exactly where it began;
        // overlapped content is carved out below when the clip list is assembled.
        start,
        // Seconds: the counts are samples of the take's own buffer.
        duration: effectiveDuration / buffer.sampleRate,
        offset: skippedSamples / buffer.sampleRate,
      };
      const reportLost = (refusal?: unknown) => {
        const err = takeNotSaved(trackName, refusal);
        console.warn(
          `[waveform-playlist] ${err.message}`,
          ...(refusal === undefined ? [] : [refusal])
        );
        setHookError(aboutTake(err, take));
        setLostTake({ trackId, ...recorded });
      };
      // An Undo, a Redo or an abort took it: nothing else can during a take.
      if (!target) {
        reportLost();
        return;
      }

      // Create new clip from recording
      const newClip: AudioClip = {
        id: createClipId(),
        ...recorded,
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
        // The arrangement refused the track (its kind changed during the take).
        reportLost(err);
      }
    },
    []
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
    setRecordingStart(null);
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
  // Another arrangement: the take ends, and is saved into its own (#1294).
  useEffect(() => {
    const current = takeRef.current;
    if (!current || current.arrangement === arrangement) return;
    // Its preview is not for a track of the same id in the other one.
    setRecordingTrackId(null);
    setRecordingStart(null);
    void endTake(current);
  }, [arrangement, endTake]);

  // For the device-switch guards below: a take captures or is being saved.
  const isCapturing = useCallback(
    () => takeRef.current !== null && phaseOf(takeRef.current) !== 'starting',
    []
  );

  // Request microphone access
  const requestMicAccess = useCallback(async () => {
    // requestAccess stops the current stream's tracks, and track.stop() fires
    // no 'ended' event — the recording's source is never rewired, so the rest
    // of the take silently records silence. Refuse while recording.
    if (isCapturing()) {
      setHookError(refusedInTake('Cannot request microphone access while recording. Stop first.'));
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
      await resumeIfAllowed();
    } catch (err) {
      setHookError({ what: 'microphone', error: toError(err) });
    }
  }, [requestAccess, isCapturing]);

  // Change device
  const changeDevice = useCallback(
    async (deviceId: string) => {
      // Same silent-silence hazard as requestMicAccess above.
      if (isCapturing()) {
        setHookError(refusedInTake('Cannot switch microphone while recording. Stop first.'));
        return;
      }
      try {
        setHookError(null);
        resetPeak();
        await requestAccess(deviceId, audioConstraintsRef.current);
        await resumeIfAllowed();
      } catch (err) {
        setHookError({ what: 'microphone', error: toError(err) });
      }
    },
    [requestAccess, resetPeak, isCapturing]
  );

  const error = hookError?.error ?? micError ?? meterError ?? recError;
  // Said by the provider that plays the arrangement: this hook can run above it.
  // Each source on its own: `error` shows an older one again when the one before
  // it is cleared.
  const heardRef = useRef<HeardErrors>({});
  useEffect(() => {
    const heard = heardRef.current;
    heardRef.current = { hookError, micError, recError };
    if (hookError?.what && hookError !== heard.hookError) {
      const { what, error, take } = hookError;
      announceFailure(arrangement, what === 'recording' ? { what, error, take } : { what, error });
    }
    if (micError && micError !== heard.micError) {
      announceFailure(arrangement, { what: 'microphone', error: micError });
    }
    // Not `meterError`: without its level the microphone may still record.
    // A microphone that is gone is said as `micError`; the take up to there is kept.
    const isNews = recError && recError !== heard.recError && recError !== lostErrorRef.current;
    if (isNews && recError.message !== MICROPHONE_LOST) {
      announceFailure(arrangement, { what: 'recording', error: recError });
    }
  }, [hookError, micError, recError, arrangement]);

  return {
    // Recording state
    isRecording,
    // Only while a take is running: a take can also end without our
    // stopRecording (the microphone is unplugged and useRecording stops itself).
    recordingTrackId: isRecording ? recordingTrackId : null,
    recordingClipName: isRecording ? recordingClipName : null,
    recordingStartSample: isRecording ? recordingStartSample : null,
    meter,
    progress,
    error,
    lostTake,

    // Microphone state
    stream,
    devices,
    hasLabels,
    selectedDevice,

    // Recording controls
    startRecording,
    stopRecording,
    requestMicAccess,
    changeDevice,
  };
}

/**
 * For a microphone that was just opened. Where the browser does not let audio
 * start yet that is no failure: the microphone is open, and the start of a take
 * asks again and reports it. Not asked earlier: in Chromium and WebKit an open
 * microphone lets audio start without a click.
 */
async function resumeIfAllowed(): Promise<void> {
  try {
    await resumeGlobalAudioContext();
  } catch (err) {
    if (toError(err).name !== 'NotAllowedError') throw err;
  }
}

/** An error of the hook's own, and what a screen reader is told that it is about: with `null` nothing, or it was told already. */
interface HookError {
  readonly what: 'recording' | 'microphone' | null;
  readonly error: Error;
  /** The take it is about, when there was one. */
  readonly take?: RecordingTake;
}

/** The errors the last render had that are announced, each by where it comes from. */
interface HeardErrors {
  readonly hookError?: HookError | null;
  readonly micError?: Error | null;
  readonly recError?: Error | null;
}

const toError = (err: unknown): Error => (err instanceof Error ? err : new Error(String(err)));

/** The take did not start, or was lost. */
const aboutTake = (err: unknown, take?: RecordingTake): HookError => ({
  what: 'recording',
  error: toError(err),
  take,
});

/** The take goes on, so its microphone would hear that it said no. */
const refusedInTake = (message: string): HookError => ({ what: null, error: new Error(message) });

/** The rate the provider draws with. Its adapter can be on another context than
 *  the one that records (playout's global one, whose rate counts with no
 *  provider). */
function drawingRate(arrangement: Arrangement): number {
  return playbackSampleRate(arrangement) ?? getGlobalContext().rawContext.sampleRate;
}

/** The device the stream's microphone track reports; `null` without one. */
function openDeviceId(stream: MediaStream | null): string | null {
  const track = stream?.getAudioTracks()[0];
  // getSettings is missing in very old browsers; an empty id names nothing.
  return track?.getSettings?.().deviceId || null;
}
