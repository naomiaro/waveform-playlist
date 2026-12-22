/**
 * Main recording hook using AudioWorklet
 */

import { useState, useRef, useCallback, useEffect } from 'react';
import { UseRecordingReturn, RecordingOptions } from '../types';
import {
  DEFAULT_SAMPLES_PER_PIXEL,
  concatenateAudioData,
  createAudioBuffer,
  appendPeaks,
  createValueSource,
  type RecordingProgress,
} from '@waveform-playlist/core';
import { getGlobalContext } from '@waveform-playlist/playout';
import { addRecordingWorkletModule } from '@waveform-playlist/worklets';

function emptyPeaks(bits: 8 | 16): Int8Array | Int16Array {
  return bits === 8 ? new Int8Array(0) : new Int16Array(0);
}

/**
 * Called with the take when it ends without a call to `stopRecording()`: the
 * microphone track ended, or the hook's effect cleanup ran mid-take (unmount,
 * Fast Refresh, a hidden `<Activity>`). `null` when no samples were captured.
 */
export type TakeEndedListener = (buffer: AudioBuffer | null) => void;

/** What `useIntegratedRecording` adds to `useRecording`. */
export interface TakeOwner {
  onTakeEnded: TakeEndedListener;
  /** The microphone track ended: the take is being finished, and captures nothing more. */
  onTakeEnding: () => void;
  /** Filled in here: makes the start in progress build nothing and resolve
   *  false, and a start made after it a new one, as an effect cleanup does. */
  cancelStartRef: { current: () => void };
}

export function useRecording(
  stream: MediaStream | null,
  options: RecordingOptions = {}
): UseRecordingReturn {
  return useRecordingWithTakeEnded(stream, options);
}

/**
 * `useRecording`, plus a listener for a take that ends by itself and a way to
 * cancel a start. Internal: `useIntegratedRecording` uses it to add such a take
 * to its track (#822) and to stop a take that is still starting (#1294).
 * The package exports `useRecording` only.
 */
export function useRecordingWithTakeEnded(
  stream: MediaStream | null,
  options: RecordingOptions = {},
  owner?: TakeOwner
): UseRecordingReturn {
  const { channelCount = 1, samplesPerPixel = DEFAULT_SAMPLES_PER_PIXEL, bits = 16 } = options;

  // State
  const [isRecording, setIsRecording] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [audioBuffer, setAudioBuffer] = useState<AudioBuffer | null>(null);
  const [error, setError] = useState<Error | null>(null);
  // Elapsed time changes every animation frame and the per-channel preview
  // peaks on every worklet message, so both live in a source instead of
  // state: the component using this hook does not re-render while recording.
  const [{ source: progress, publish: publishProgressValue }] = useState(() =>
    createValueSource<RecordingProgress>({ duration: 0, peaks: [emptyPeaks(bits)] })
  );

  // Per-instance flag to prevent loading worklet multiple times within the same hook instance.
  // Note: Multiple hook instances each have their own ref — see "Multi-Instance Worklet
  // Registration Gap" in recording/CLAUDE.md for the known limitation and planned fix.
  const workletLoadedRef = useRef<boolean>(false);

  // Refs for AudioWorklet and data accumulation
  const workletNodeRef = useRef<AudioWorkletNode | null>(null);
  const mediaStreamSourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
  // Per-channel sample accumulation: recordedChunksRef[channelIndex] = Float32Array[]
  const recordedChunksRef = useRef<Float32Array[][]>([]);
  const totalSamplesRef = useRef(0);
  const animationFrameRef = useRef<number | null>(null);
  const startTimeRef = useRef<number>(0);
  const isRecordingRef = useRef<boolean>(false);
  const isPausedRef = useRef<boolean>(false);
  const audioTrackRef = useRef<MediaStreamTrack | null>(null);
  const onTrackEndedRef = useRef<(() => void) | null>(null);
  const stopRecordingRef = useRef<(() => Promise<AudioBuffer | null>) | null>(null);
  // Resolved when the worklet posts the final done message after a stop command.
  const stopAckResolveRef = useRef<(() => void) | null>(null);
  // True from the start of stopRecording until it resolves. Distinct from
  // isPausedRef (user explicitly paused) — both freeze the duration tick,
  // but conflating them risks pauseRecording becoming a no-op while we're
  // stopping, or vice versa.
  const isStoppingRef = useRef<boolean>(false);
  // In-flight stop result — re-entrant stopRecording calls await this
  // instead of running a second handshake.
  const stopPromiseRef = useRef<Promise<AudioBuffer | null> | null>(null);
  // Assigned each render below (same pattern as stopRecordingRef) so the
  // stable stopRecording callback can invoke the handshake implementation.
  const finishStopRecordingRef = useRef<(() => Promise<AudioBuffer | null>) | null>(null);
  // The mount epoch of the start in progress, null when none. Set
  // synchronously at startRecording entry. isRecordingRef only flips after
  // several awaits — without this, two rapid start calls both pass the guard
  // and build two capture pipelines feeding one chunk store. A start parked
  // from before a cleanup does not block one made after it: it returns false
  // at its epoch check, the last step before building anything (#947).
  const startingEpochRef = useRef<symbol | null>(null);
  // Set by the unmount cleanup so a startRecording continuation that was
  // parked on an await doesn't build an ownerless capture graph.
  const isUnmountedRef = useRef<boolean>(false);
  // Replaced by each of the effect's cleanups. A startRecording that was parked on an await
  // across a cleanup and a new setup (Fast Refresh, an <Activity> hidden and
  // shown) finds isUnmountedRef reset; the epoch tells it the cleanup ran, and
  // with it the cleanup of whoever owns the stream, which stops it. Replaced in
  // the cleanup, not the setup: a start made on mount before this hook's
  // effect runs (a child's effect, any layout effect) belongs to this mount
  // (#947).
  const mountEpochRef = useRef<symbol>(Symbol('mount'));
  // Elapsed seconds, and the preview peaks accumulated so far. Written by the
  // duration loop and the worklet handler; published together, at most once
  // per animation frame, by publishProgress.
  const durationRef = useRef<number>(0);
  // Read when a take ends by itself, which can be long after the render that
  // passed the listener.
  const ownerRef = useRef(owner);
  ownerRef.current = owner;
  const peaksRef = useRef<(Int8Array | Int16Array)[]>(progress.getSnapshot().peaks);

  const publishProgress = useCallback(() => {
    const current = progress.getSnapshot();
    if (current.duration === durationRef.current && current.peaks === peaksRef.current) return;
    publishProgressValue({ duration: durationRef.current, peaks: peaksRef.current });
  }, [progress, publishProgressValue]);

  // Shared duration update loop — starts a rAF loop that updates duration
  // from performance.now() and publishes the progress once per frame. Used by
  // both startRecording and resumeRecording.
  const startDurationLoop = useCallback(() => {
    const tick = () => {
      if (isRecordingRef.current && !isPausedRef.current && !isStoppingRef.current) {
        durationRef.current = (performance.now() - startTimeRef.current) / 1000;
        publishProgress();
        animationFrameRef.current = requestAnimationFrame(tick);
      }
    };
    tick();
  }, [publishProgress]);

  // Load AudioWorklet module
  const loadWorklet = useCallback(async () => {
    // Skip if already loaded to prevent "already registered" error
    if (workletLoadedRef.current) {
      return;
    }

    try {
      const context = getGlobalContext();
      // Use addRecordingWorkletModule with rawContext.audioWorklet.addModule callback.
      // Can't use Tone.js addAudioWorkletModule — it caches a single _workletPromise
      // per context, silently skipping subsequent URLs.
      const rawCtx = context.rawContext as AudioContext;
      await addRecordingWorkletModule((url) => rawCtx.audioWorklet.addModule(url));
      workletLoadedRef.current = true;
    } catch (err) {
      console.warn('[waveform-playlist] Failed to load AudioWorklet module:', String(err));
      const error = new Error('Failed to load recording processor: ' + String(err));
      throw error;
    }
  }, []);

  // Start recording. Resolves true when the capture pipeline started.
  const startRecording = useCallback(async (): Promise<boolean> => {
    const refuseEndedStream = (message: string): boolean => {
      if (stream?.getAudioTracks()[0]?.readyState !== 'ended') return false;
      setError(new Error(message));
      return true;
    };
    if (isRecordingRef.current || startingEpochRef.current === mountEpochRef.current) return false;
    if (!stream) {
      setError(new Error('No microphone stream available'));
      return false;
    }
    // An ended track delivers silence and fires no further event.
    // useMicrophoneAccess clears such a stream; one the app passes in itself
    // can still be ended. Refuse, in place of a silent take.
    if (
      refuseEndedStream(
        'The microphone stream has ended (the device was disconnected or its permission revoked). Request microphone access again.'
      )
    )
      return false;
    const mountEpoch = mountEpochRef.current;
    startingEpochRef.current = mountEpoch;

    try {
      setError(null);

      // Use Tone.js Context for cross-browser compatibility
      const context = getGlobalContext();

      // Resume AudioContext if suspended
      if (context.state === 'suspended') {
        await context.resume();
      }

      // Load worklet module
      await loadWorklet();

      // Unmounted while awaiting resume/module load — abort before any graph
      // nodes exist. A continuation past this point would start an ownerless
      // session: the rAF loop reschedules forever and chunks accumulate with
      // nothing left to stop them.
      // The same after a cleanup followed by a new setup: the take would read
      // a stream its owner stopped in that cleanup (#822).
      if (isUnmountedRef.current || mountEpoch !== mountEpochRef.current) return false;
      // The stream can have ended during the awaits: its owner opened another
      // microphone (a stopped track fires no `ended`), or it was unplugged
      // before the take's own listener exists. Refuse, in place of a take
      // that records silence and does not end by itself (#947).
      if (
        refuseEndedStream(
          'The microphone changed or was disconnected while recording was starting. Start recording again.'
        )
      )
        return false;

      // Create MediaStreamSource from Tone's context
      // Each hook creates its own source to avoid cross-context issues in Firefox
      const source = context.createMediaStreamSource(stream);
      mediaStreamSourceRef.current = source;

      // Use the stream track's actual channel count from getSettings().
      // source.channelCount defaults to 2 per Web Audio spec (not the mic's
      // real count). Fall back to user-provided channelCount if unavailable.
      const detectedChannelCount = stream.getAudioTracks()[0]?.getSettings().channelCount;
      if (detectedChannelCount === undefined) {
        console.warn(
          `[waveform-playlist] Could not detect stream channel count, using fallback: ${channelCount}`
        );
      }
      const streamChannelCount = detectedChannelCount ?? channelCount;

      const workletNode = context.createAudioWorkletNode('recording-processor', {
        channelCount: streamChannelCount,
        channelCountMode: 'explicit' as globalThis.ChannelCountMode,
      });
      workletNodeRef.current = workletNode;

      workletNode.onprocessorerror = (event) => {
        console.warn('[waveform-playlist] Recording worklet processor error:', String(event));
        setError(new Error('Recording processor encountered an error'));
      };

      // Reset state before connecting — prevents race where a worklet message
      // arrives before refs are cleared, corrupting samplesProcessedBefore calculations
      recordedChunksRef.current = Array.from({ length: streamChannelCount }, () => []);
      totalSamplesRef.current = 0;
      durationRef.current = 0;
      peaksRef.current = Array.from({ length: streamChannelCount }, () => emptyPeaks(bits));
      publishProgress();
      setAudioBuffer(null);

      // Listen for audio data from worklet
      workletNode.port.onmessage = (event: MessageEvent) => {
        const { channels, done } = event.data as {
          channels: Float32Array[];
          done?: boolean;
        };

        // Empty messages can arrive from the final stop ack when nothing was buffered.
        // Handle channels first if present, then resolve the stop barrier.
        if (channels && channels.length > 0 && channels[0] && channels[0].length > 0) {
          for (let ch = 0; ch < channels.length; ch++) {
            if (!recordedChunksRef.current[ch]) {
              console.warn(
                `[waveform-playlist] Unexpected channel ${ch} from worklet (expected ${recordedChunksRef.current.length})`
              );
              recordedChunksRef.current[ch] = [];
            }
            recordedChunksRef.current[ch].push(channels[ch]);
          }
          // Capture sample offset before incrementing — used by peak alignment
          const samplesProcessedBefore = totalSamplesRef.current;
          totalSamplesRef.current += channels[0].length;

          // Skip live-preview peak updates while stop is in flight. The
          // queue may have many flushes pending; updating peaks for each
          // would let the live-preview waveform grow visibly past where
          // the user stopped, only to be replaced moments later by the
          // final clip (which is shorter due to latency compensation).
          // Chunks are already pushed above so no audio is lost.
          if (stopAckResolveRef.current === null) {
            // A new outer array per message (one entry per channel); the
            // duration loop publishes it on the next frame.
            const previous = peaksRef.current;
            peaksRef.current = channels.map((channel, ch) =>
              appendPeaks(
                previous[ch] ?? emptyPeaks(bits),
                channel,
                samplesPerPixel,
                samplesProcessedBefore,
                bits
              )
            );
            // While paused the loop is not running; messages already queued
            // when the pause was sent still belong in the preview.
            if (isPausedRef.current) publishProgress();
          }
        }

        if (done) {
          stopAckResolveRef.current?.();
          stopAckResolveRef.current = null;
        }

        // Note: VU meter levels come from useMicrophoneLevel (meter-processor worklet)
        // We don't update level/peakLevel here to avoid conflicting state updates
      };

      // Connect and start — after state reset and handler setup
      source.connect(workletNode);
      // Do NOT send sampleRate — worklet uses its global sampleRate (always correct)
      workletNode.port.postMessage({ command: 'start', channelCount: streamChannelCount });

      // Listen on MediaStreamTrack for mic unplug (MediaStream has no 'ended' event)
      const audioTrack = stream.getAudioTracks()[0] ?? null;
      audioTrackRef.current = audioTrack;
      if (audioTrack) {
        const onEnded = () => {
          console.warn('[waveform-playlist] Audio track ended (mic unplugged or revoked)');
          // Stop recording to clean up worklet, rAF loop, and UI state. The
          // take up to here is kept: it is in `audioBuffer`, and goes to the
          // listener.
          ownerRef.current?.onTakeEnding();
          const stopped = stopRecordingRef.current?.();
          setError(new Error('Microphone disconnected during recording'));
          stopped?.then((buffer) => ownerRef.current?.onTakeEnded(buffer));
        };
        onTrackEndedRef.current = onEnded;
        audioTrack.addEventListener('ended', onEnded);
      }

      isRecordingRef.current = true;
      isPausedRef.current = false;
      setIsRecording(true);
      setIsPaused(false);
      startTimeRef.current = performance.now();
      startDurationLoop();
      return true;
    } catch (err) {
      console.warn('[waveform-playlist] Failed to start recording:', String(err));
      // One that a cleanup or a cancel made stale is nobody's any more.
      if (mountEpoch !== mountEpochRef.current) return false;
      setError(err instanceof Error ? err : new Error('Failed to start recording'));
      return false;
    } finally {
      // A start made after a cleanup owns the flag now.
      if (startingEpochRef.current === mountEpoch) startingEpochRef.current = null;
    }
  }, [
    stream,
    channelCount,
    samplesPerPixel,
    bits,
    loadWorklet,
    startDurationLoop,
    publishProgress,
  ]);

  // Stop recording
  const stopRecording = useCallback(async (): Promise<AudioBuffer | null> => {
    if (!isRecordingRef.current) {
      return null;
    }
    // Re-entrant stop (double-click, unmount cleanup while a stop is
    // pending): a second handshake would overwrite the ack resolver —
    // stranding the first call on its safety timeout — and post a redundant
    // stop command. Both callers observe the same in-flight stop.
    if (isStoppingRef.current) {
      return stopPromiseRef.current ?? null;
    }
    // Freeze the duration tick immediately so the live-preview width
    // (progress.duration * sampleRate) doesn't keep growing
    // during the worklet stop handshake / queue drain. isStoppingRef
    // stops the rAF tick from rescheduling; cancelling animationFrameRef
    // kills any frame already queued.
    isStoppingRef.current = true;
    const stopPromise = finishStopRecordingRef.current!();
    stopPromiseRef.current = stopPromise;
    return stopPromise;
  }, []);

  // The AudioBuffer of the chunks received so far; null when there are none
  // (stop called immediately after start): a 0-length AudioBuffer throws.
  const buildTakeBuffer = useCallback((): AudioBuffer | null => {
    const context = getGlobalContext();
    const rawContext = context.rawContext as AudioContext;
    const numChannels = recordedChunksRef.current.length || channelCount;
    const channelData = recordedChunksRef.current.map((chunks) => concatenateAudioData(chunks));
    const totalSamples = channelData[0]?.length ?? 0;
    if (totalSamples === 0) {
      console.warn('[waveform-playlist] Recording stopped with 0 samples captured — discarding');
      return null;
    }
    return createAudioBuffer(rawContext, channelData, rawContext.sampleRate, numChannels);
  }, [channelCount]);

  const cancelStart = useCallback(() => {
    mountEpochRef.current = Symbol('cancelled start');
    // Capturing already, in the microtasks before its start resolves: nobody
    // will take what it captured.
    if (isRecordingRef.current) void stopRecording();
  }, [stopRecording]);
  if (owner) owner.cancelStartRef.current = cancelStart;

  // The actual stop handshake — only ever invoked via stopRecording's
  // re-entrancy gate above.
  const finishStopRecording = useCallback(async (): Promise<AudioBuffer | null> => {
    try {
      if (animationFrameRef.current !== null) {
        cancelAnimationFrame(animationFrameRef.current);
        animationFrameRef.current = null;
      }

      // Remove mic-unplug listener
      if (audioTrackRef.current && onTrackEndedRef.current) {
        audioTrackRef.current.removeEventListener('ended', onTrackEndedRef.current);
        audioTrackRef.current = null;
        onTrackEndedRef.current = null;
      }

      // Stop the worklet and wait for its final flush message before reading chunks.
      // Without the await, the partial buffer at the end of recording arrives after
      // the AudioBuffer is built and is silently dropped.
      // Snapshot the worklet node once — the drain loop yields the event loop
      // for up to 250ms, during which an unmount-cleanup could null the ref.
      const node = workletNodeRef.current;
      if (node) {
        const stopAck = new Promise<void>((resolve) => {
          stopAckResolveRef.current = resolve;
        });
        let timeoutId: ReturnType<typeof setTimeout> | undefined;
        // Safety timeout (1s) — purely a circuit breaker for a truly failed
        // worklet (crashed, context closed). The drain loop below catches
        // any straggler flush messages that were queued before the timeout
        // fired, so chunks are complete even when this fires.
        const timeout = new Promise<void>((resolve) => {
          timeoutId = setTimeout(resolve, 1000);
        });

        node.port.postMessage({ command: 'stop' });
        await Promise.race([stopAck, timeout]);
        clearTimeout(timeoutId);
        stopAckResolveRef.current = null;

        // Drain the event-loop queue. During recording the worklet posts a
        // flush every ~16ms; if main was slower than that, messages back up.
        // Yield repeatedly until totalSamplesRef stabilizes for several
        // consecutive ticks — at that point the queue is empty.
        let lastSamples = -1;
        let stable = 0;
        for (let i = 0; i < 50; i++) {
          if (totalSamplesRef.current === lastSamples) {
            if (++stable >= 3) break;
          } else {
            stable = 0;
            lastSamples = totalSamplesRef.current;
          }
          await new Promise<void>((r) => setTimeout(r, 5));
        }

        // Null the handler so any late delivery from this worklet doesn't
        // contaminate a subsequent recording session's chunks.
        node.port.onmessage = null;

        // Disconnect worklet from source
        if (mediaStreamSourceRef.current) {
          try {
            mediaStreamSourceRef.current.disconnect(node);
          } catch (err) {
            console.warn('[waveform-playlist] Source disconnect during stop:', String(err));
          }
        }
        node.disconnect();

        // Session fully torn down — null the refs so the unmount cleanup
        // doesn't post a redundant stop to the already-stopped worklet.
        workletNodeRef.current = null;
        mediaStreamSourceRef.current = null;
      }

      // Create final AudioBuffer from accumulated per-channel chunks
      const buffer = buildTakeBuffer();
      if (!buffer) return null;

      setAudioBuffer(buffer);
      durationRef.current = buffer.duration;
      publishProgress();

      return buffer;
    } catch (err) {
      console.warn('[waveform-playlist] Failed to stop recording:', String(err));
      setError(err instanceof Error ? err : new Error('Failed to stop recording'));
      return null;
    } finally {
      // Always clear recording flags, even on failure — otherwise the UI gets
      // stuck in "recording" state if AudioBuffer creation throws.
      isRecordingRef.current = false;
      isPausedRef.current = false;
      isStoppingRef.current = false;
      setIsRecording(false);
      setIsPaused(false);
    }
  }, [buildTakeBuffer, publishProgress]);
  stopRecordingRef.current = stopRecording;
  finishStopRecordingRef.current = finishStopRecording;
  const buildTakeBufferRef = useRef(buildTakeBuffer);
  buildTakeBufferRef.current = buildTakeBuffer;

  // Pause recording — guards read refs, not state: a pause in the same tick
  // as start/resume closes over stale state and silently no-ops while the
  // worklet keeps capturing (only visible in the resulting buffer length).
  const pauseRecording = useCallback(() => {
    if (isRecordingRef.current && !isPausedRef.current && !isStoppingRef.current) {
      workletNodeRef.current?.port.postMessage({ command: 'pause' });
      if (animationFrameRef.current !== null) {
        cancelAnimationFrame(animationFrameRef.current);
        animationFrameRef.current = null;
      }
      isPausedRef.current = true;
      // The loop that publishes once per frame has just been cancelled: show
      // what arrived since its last frame.
      publishProgress();
      setIsPaused(true);
    }
  }, [publishProgress]);

  // Resume recording — same ref-based guards as pauseRecording.
  const resumeRecording = useCallback(() => {
    if (isRecordingRef.current && isPausedRef.current && !isStoppingRef.current) {
      workletNodeRef.current?.port.postMessage({ command: 'resume' });
      isPausedRef.current = false;
      setIsPaused(false);
      startTimeRef.current = performance.now() - durationRef.current * 1000;
      startDurationLoop();
    }
  }, [startDurationLoop]);

  // Cleanup on unmount — the capture refs are read in the cleanup, not copied
  // in the effect body. Copying refs in the body (project skill
  // `react-patterns`, "Copy Refs in useEffect Body") doesn't apply to [] deps —
  // these refs are null at mount and only set later during startRecording.
  useEffect(() => {
    // Reset on (re)mount — StrictMode dev remounts reuse the same hook
    // instance, so a flag left true by the probe-unmount's cleanup would
    // make startRecording abort forever.
    isUnmountedRef.current = false;
    return () => {
      // Abort any startRecording continuation parked on an await — it must
      // not build the capture graph after unmount.
      isUnmountedRef.current = true;
      mountEpochRef.current = Symbol('mount');
      // Remove mic-unplug listener
      if (audioTrackRef.current && onTrackEndedRef.current) {
        audioTrackRef.current.removeEventListener('ended', onTrackEndedRef.current);
      }
      if (workletNodeRef.current) {
        workletNodeRef.current.port.postMessage({ command: 'stop' });
        // Nothing the worklet still sends may reach `progress`: a subscriber
        // can outlive this hook, and while paused a message publishes directly.
        workletNodeRef.current.port.onmessage = null;

        // Disconnect worklet from source
        if (mediaStreamSourceRef.current) {
          try {
            mediaStreamSourceRef.current.disconnect(workletNodeRef.current);
          } catch (err) {
            console.warn('[waveform-playlist] Source disconnect during cleanup:', String(err));
          }
        }
        try {
          workletNodeRef.current.disconnect();
        } catch (err) {
          console.warn('[waveform-playlist] Worklet disconnect during cleanup:', String(err));
        }
      }
      if (animationFrameRef.current !== null) {
        cancelAnimationFrame(animationFrameRef.current);
      }
      // Don't close the global AudioContext - it's shared across the app

      // The same cleanup runs for Fast Refresh and a hidden <Activity>, after
      // which this hook lives on: the capture graph above is gone, so the take
      // is over and the state has to say so (#822). A stop already in flight
      // finishes by itself (its worklet no longer answers, so on its safety
      // timeout) and delivers the take to its caller.
      if (!isRecordingRef.current || isStoppingRef.current) return;
      // The other refs of the take (paused, the frame, the source, the track
      // and its listener) keep their values: a start writes them before
      // anything reads them, and a second cleanup only removes and cancels
      // what is gone.
      isRecordingRef.current = false;
      workletNodeRef.current = null;
      // What was received so far is the take. The worklet's last partial
      // flush and any message it had posted that was not delivered yet are
      // not in it: a cleanup cannot wait for the stop handshake and its drain.
      let buffer: AudioBuffer | null = null;
      try {
        buffer = buildTakeBufferRef.current();
      } catch (err) {
        console.warn('[waveform-playlist] Failed to keep the interrupted take:', String(err));
      }
      setIsRecording(false);
      setIsPaused(false);
      if (buffer) setAudioBuffer(buffer);
      try {
        ownerRef.current?.onTakeEnded(buffer);
      } catch (err) {
        // A throw must not leave an effect cleanup.
        console.warn('[waveform-playlist] Failed to hand over the interrupted take:', String(err));
      }
    };
  }, []);

  return {
    isRecording,
    isPaused,
    progress,
    audioBuffer,
    startRecording,
    stopRecording,
    pauseRecording,
    resumeRecording,
    error,
  };
}
