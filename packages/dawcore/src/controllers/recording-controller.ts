import type { ReactiveController, ReactiveControllerHost } from 'lit';
import type { Bits } from '@waveform-playlist/core';
import type { DawWaveformElement } from '../elements/daw-waveform';
import { addRecordingWorkletModule } from '@waveform-playlist/worklets';
import {
  appendPeaks,
  concatenateAudioData,
  createAudioBuffer,
  createValueSource,
  resolveRecordingOffsetSamples,
} from '@waveform-playlist/core';
import type { RecordingTake, TakePhase } from '@waveform-playlist/engine';
import type {
  DawRecordingStartDetail,
  DawRecordingCompleteDetail,
  DawRecordingErrorDetail,
  DawRecordingPauseDetail,
  DawRecordingResumeDetail,
} from '../events';

export interface RecordingOptions {
  trackId?: string;
  bits?: 8 | 16;
  /** Fallback channel count when stream doesn't report one via getSettings(). Must be 1 or 2. */
  channelCount?: 1 | 2;
  /** Where the take starts on the timeline, in seconds. Default: the playhead. */
  start?: number;
  /** Start playback during recording so user hears existing tracks. */
  overdub?: boolean;
  /**
   * Latency offset to skip at the start of the recording, in **seconds**.
   * Absolute replacement for the auto-computed `outputLatency`-based value —
   * use this to apply an externally-measured round-trip latency. `0` disables
   * compensation; when omitted, the auto-computed value is used.
   * Negative or non-finite values are treated as 0.
   */
  latencyOffset?: number;
  /**
   * Display name for the take: shown in the live-preview clip header while
   * recording and used as the finalized clip's name, trimmed. With no name
   * (none, or empty or only whitespace) the header reads "Recording…" and the
   * clip is named "Recording" (core's `recordingPreviewName` and
   * `recordedClipName`, as in the React editor's `startRecording({ clipName })`
   * and `recordingState.clipName`).
   */
  clipName?: string;
}

export interface RecordingSession {
  readonly trackId: string;
  readonly stream: MediaStream;
  readonly source: { disconnect(): void; connect(dest: unknown): void };
  readonly workletNode: { port: MessagePort; disconnect(): void };
  readonly chunks: Float32Array[][];
  totalSamples: number;
  readonly peaks: (Int8Array | Int16Array)[];
  /** Where the take starts on the timeline, in seconds. */
  readonly start: number;
  readonly channelCount: number;
  /** Sample rate of the AudioContext the worklet captured at. The finalized
   * AudioBuffer must be labeled with THIS rate — the host's sticky
   * effectiveSampleRate can lag after a context swap, mislabeling the take
   * (~8.9% off-speed for 44.1k vs 48k). */
  readonly captureSampleRate: number;
  readonly bits: Bits;
  isFirstMessage: boolean;
  /** Latency samples to skip in live preview (outputLatency only). */
  readonly latencySamples: number;
  /** Display name for the take (preview header + finalized clip name). */
  readonly clipName?: string;
  readonly wasOverdub: boolean;
  readonly take: HeldTake;
  /** An overdub start that was paused while it was starting: the first resume
   * starts the playback. */
  owesPlayback: boolean;
  /** Set during stopRecording, cleared by the done message from the worklet. */
  stopAckResolve: (() => void) | null;
  /** In-flight stop completion — re-entrant stopRecording calls await this
   * instead of running a second handshake. */
  stopPromise: Promise<void> | null;
  /** True from the start of stopRecording until the session is deleted.
   * Guards pauseRecording / resumeRecording so a mid-drain pause toggle
   * can't dispatch events for a session that's already terminating. */
  stopping: boolean;
}

/** Readonly view of a recording session for external consumers. */
export type ReadonlyRecordingSession = Readonly<
  Omit<RecordingSession, 'chunks' | 'peaks' | 'latencySamples' | 'take' | 'owesPlayback'>
> & {
  readonly latencySamples: number;
  readonly chunks: ReadonlyArray<ReadonlyArray<Float32Array>>;
  readonly peaks: ReadonlyArray<Int8Array | Int16Array>;
};

/** Narrow interface for the host editor. */
export interface RecordingHost extends ReactiveControllerHost {
  readonly audioContext: AudioContext;
  readonly samplesPerPixel: number;
  /** Render-space samples-per-pixel. In beats mode this is derived from
   * ticksPerPixel/bpm and differs from samplesPerPixel — live-preview peaks
   * must be generated at THIS scale or the drawn waveform disagrees with the
   * preview container's width/position. */
  readonly renderSamplesPerPixel: number;
  readonly effectiveSampleRate: number;
  readonly _selectedTrackId: string | null;
  /** Live playhead position in seconds. Must read from the engine during
   * playback — a cached field only written on pause/stop/seek lags the real
   * position and misplaces punch-in (record-during-playback) clips. */
  readonly currentTime: number;
  readonly shadowRoot: ShadowRoot | null;
  _addRecordedClip?(
    trackId: string,
    buf: AudioBuffer,
    start: number,
    duration: number,
    offset?: number,
    clipName?: string
  ): void;
  /** Put the take on the arrangement (#1294), where the playback controls
   *  reach it and its track plays muted (#843): a punch-in replaces what it
   *  overlaps, which must not play under it. Returns what removes it. */
  _addTake?(take: RecordingTake): () => void;
  /** Playback runs: an overdub goes on with it instead of starting it again. */
  readonly isPlaying?: boolean;
  play?(startTime?: number): Promise<void>;
  stop?(): void;
  dispatchEvent(event: Event): boolean;
  /**
   * Register a worklet module URL on the adapter's AudioContext.
   * Abstracts native vs standardized-audio-context differences.
   * When absent, falls back to native audioContext.audioWorklet.addModule().
   */
  addWorkletModule?(url: string): Promise<void>;
  /**
   * Create an AudioWorkletNode on the adapter's context.
   * When absent, falls back to new AudioWorkletNode(audioContext, ...).
   */
  createAudioWorkletNode?(name: string, options?: AudioWorkletNodeOptions): AudioWorkletNode;
  /**
   * Create a MediaStreamSource on the adapter's context.
   * When absent, falls back to audioContext.createMediaStreamSource().
   */
  createMediaStreamSource?(stream: MediaStream): MediaStreamAudioSourceNode;
}

/** The controller's side of a take on the arrangement. */
interface HeldTake {
  publish(phase: TakePhase): void;
  /** Called once, when nothing of the take is left to do. */
  remove(): void;
}

/** Bookkeeping for a startRecording still in its async setup window
 * (session not yet in _sessions). */
interface StartingEntry {
  readonly take: HeldTake;
  /** Paused while starting: the take starts paused. */
  held: boolean;
  /** True once the start has put its session in _sessions. From then on the
   * session itself says whether a take is running. */
  sessionCreated: boolean;
  /** Set by a stop or a disconnect: the start was reported as cancelled and
   * is no longer in _starting, so it ends silently after its awaits. */
  cancelled: boolean;
}

export class RecordingController implements ReactiveController {
  private _host: RecordingHost & HTMLElement;
  private _sessions = new Map<string, RecordingSession>();
  /** Each session's mic-unplug listener, aborted when the session ends. */
  private _trackEndedListeners = new WeakMap<RecordingSession, AbortController>();
  /** Track IDs with a startRecording in flight (session not yet in _sessions).
   * The session is only set after several awaits — without this, two rapid
   * start calls both pass the _sessions guard and build two capture
   * pipelines feeding one session (garbled audio + a leaked worklet). */
  private _starting = new Map<string, StartingEntry>();
  /** True between hostDisconnected and hostConnected. An in-flight
   * startRecording consults this after its awaits so a teardown mid-setup
   * doesn't leak a live capture session on a detached editor. */
  private _hostDisconnected = false;
  private _workletLoadedCtx: AudioContext | null = null;
  /** Tracks worklet pause state explicitly so external consumers (editor,
   * pause button, spacebar) can share one source of truth. */
  private _isPaused = false;

  constructor(host: RecordingHost & HTMLElement) {
    this._host = host;
    host.addController(this);
  }

  hostConnected() {
    this._hostDisconnected = false;
  }

  hostDisconnected() {
    this._hostDisconnected = true;
    for (const [trackId, entry] of [...this._starting]) {
      if (!entry.sessionCreated) {
        this._cancelStart(trackId, entry, 'editor was disconnected during setup');
      }
    }
    for (const trackId of [...this._sessions.keys()]) {
      // notifyError: captured audio is silently discarded here — without an
      // event, record buttons living in a still-connected <daw-transport>
      // stay wedged in their recording state forever.
      this._cleanupSession(trackId, true);
    }
    this._workletLoadedCtx = null;
  }

  get isRecording(): boolean {
    // The start window counts: <daw-stop-button> gates stopRecording() on
    // this getter, so excluding it would make the stop-during-start cancel
    // path unreachable from the stop button. A start that has made its
    // session is counted through _sessions: once that take was stopped,
    // nothing records, also while its overdub playback is still starting.
    return this._sessions.size > 0 || [...this._starting.values()].some((e) => !e.sessionCreated);
  }

  get isPaused(): boolean {
    return this._isPaused && this._sessions.size > 0;
  }

  getSession(trackId: string): ReadonlyRecordingSession | undefined {
    return this._sessions.get(trackId);
  }

  /**
   * Whether a start on `trackId` is refused, with the warning that says why.
   * One take records at a time: the editor's stopRecording(),
   * pauseRecording() and resumeRecording() name no track, so a take on a
   * second track could not be stopped or paused on its own (simultaneous
   * takes are #471). A start that already made its session and is only
   * waiting for overdub playback does not block another track: its take is
   * in `_sessions` while it runs, and gone once it was stopped.
   */
  refusesStart(trackId: string): boolean {
    if (this._sessions.has(trackId) || this._starting.has(trackId)) {
      console.warn('[dawcore] RecordingController: Already recording on track "' + trackId + '"');
      return true;
    }
    const startingWithoutSession = [...this._starting]
      .filter(([, entry]) => !entry.sessionCreated)
      .map(([id]) => id);
    const runningTrackId = [...this._sessions.keys(), ...startingWithoutSession][0];
    if (runningTrackId === undefined) return false;
    console.warn(
      '[dawcore] RecordingController: A take is running on track "' +
        runningTrackId +
        '"; recording on track "' +
        trackId +
        '" was not started. Stop the running take first: one take records at a time.'
    );
    return true;
  }

  async startRecording(stream: MediaStream, options: RecordingOptions = {}): Promise<void> {
    const trackId = options.trackId ?? this._host._selectedTrackId;
    if (!trackId) {
      console.warn('[dawcore] RecordingController: No track selected for recording');
      return;
    }
    if (this.refusesStart(trackId)) return;
    const take = this._holdTake(trackId);
    const startEntry: StartingEntry = {
      take,
      held: false,
      sessionCreated: false,
      cancelled: false,
    };
    this._starting.set(trackId, startEntry);

    const bits: Bits = options.bits ?? 16;

    try {
      const rawCtx = this._host.audioContext;

      // A suspended context delivers no samples while the UI shows recording
      // (worklet process() never runs). Resume before wiring the capture
      // graph — parity with the React hook, which resumes at record start.
      if (rawCtx.state === 'suspended') {
        await rawCtx.resume();
      }

      // Load worklet module — guard tied to context identity so a
      // swapped AudioContext gets the module re-registered.
      if (!this._workletLoadedCtx || this._workletLoadedCtx !== rawCtx) {
        const addModule = this._host.addWorkletModule
          ? (url: string) => this._host.addWorkletModule!(url)
          : (url: string) => rawCtx.audioWorklet.addModule(url);
        await addRecordingWorkletModule(addModule);
        this._workletLoadedCtx = rawCtx;
      }

      // A stop or a disconnect during the awaits above (context resume,
      // worklet module load — 50-300ms on first use) has cancelled the start
      // and reported it. Nothing is wired yet, so there is nothing to clean up.
      // NOTE: this re-check must stay AFTER every await that precedes
      // _sessions.set() — inserting a new await below it reopens the race.
      if (startEntry.cancelled) return;
      if (this._hostDisconnected) {
        this._cancelStart(trackId, startEntry, 'editor was disconnected during setup');
        return;
      }

      // Detect channel count from stream (not source.channelCount — defaults to 2 per spec).
      // Fall back to user-provided channelCount option, then 1.
      const detectedChannelCount = stream.getAudioTracks()[0]?.getSettings()?.channelCount;
      if (detectedChannelCount === undefined && options.channelCount !== undefined) {
        console.warn(
          '[dawcore] Could not detect stream channel count, using fallback: ' + options.channelCount
        );
      }
      const channelCount = detectedChannelCount ?? options.channelCount ?? 1;

      // The playhead, on a whole sample of the editor's rate (as the preview is drawn).
      const rate = this._host.effectiveSampleRate;
      const start = options.start ?? Math.floor(this._host.currentTime * rate) / rate;

      // Compute latency offset once at start (doesn't change during session).
      // An explicit latencyOffset option (seconds) replaces the outputLatency
      // estimate; native transport has no scheduler look-ahead (lookAhead: 0).
      const latencySamples = resolveRecordingOffsetSamples({
        overrideSeconds: options.latencyOffset,
        outputLatency: rawCtx.outputLatency ?? 0,
        lookAhead: 0,
        sampleRate: rawCtx.sampleRate,
      });

      // Use host methods when available (supports standardized-audio-context),
      // fall back to native AudioContext methods.
      const source = this._host.createMediaStreamSource
        ? this._host.createMediaStreamSource(stream)
        : rawCtx.createMediaStreamSource(stream);
      const workletNode = this._host.createAudioWorkletNode
        ? this._host.createAudioWorkletNode('recording-processor', {
            channelCount,
            channelCountMode: 'explicit' as globalThis.ChannelCountMode,
          })
        : new AudioWorkletNode(rawCtx, 'recording-processor', {
            channelCount,
            channelCountMode: 'explicit' as globalThis.ChannelCountMode,
          });

      // Listen on MediaStreamTrack (not MediaStream — MediaStream has no 'ended' event)
      const audioTrack = stream.getAudioTracks()[0] ?? null;
      const onTrackEnded = audioTrack
        ? () => {
            if (this._sessions.has(trackId)) {
              this.stopRecording(trackId);
            }
          }
        : null;

      const session: RecordingSession = {
        trackId,
        stream,
        source,
        workletNode,
        chunks: Array.from({ length: channelCount }, () => []),
        totalSamples: 0,
        peaks: Array.from({ length: channelCount }, () =>
          bits === 8 ? new Int8Array(0) : new Int16Array(0)
        ),
        start,
        channelCount,
        captureSampleRate: rawCtx.sampleRate,
        bits,
        isFirstMessage: true,
        latencySamples,
        clipName: options.clipName,
        wasOverdub: options.overdub ?? false,
        take,
        owesPlayback: false,
        stopAckResolve: null,
        stopPromise: null,
        stopping: false,
      };
      this._sessions.set(trackId, session);
      startEntry.sessionCreated = true;

      // dawcore CLAUDE.md: wire onmessage BEFORE source.connect() and postMessage start
      workletNode.port.onmessage = (e: MessageEvent) => {
        this._onWorkletMessage(trackId, e.data);
      };
      source.connect(workletNode);
      workletNode.port.postMessage({ command: 'start', channelCount });

      // Attach mic-unplug listener (stored in session for cleanup)
      if (audioTrack && onTrackEnded) {
        const listener = new AbortController();
        this._trackEndedListeners.set(session, listener);
        audioTrack.addEventListener('ended', onTrackEnded, { signal: listener.signal });
      }

      // The take captures from here on, and its track plays muted, before the
      // overdub playback below so the track never blips.
      if (!startEntry.held) take.publish('recording');

      this._host.dispatchEvent(
        new CustomEvent<DawRecordingStartDetail>('daw-recording-start', {
          bubbles: true,
          composed: true,
          detail: { trackId, stream },
        })
      );

      this._host.requestUpdate();

      if (startEntry.held) {
        session.owesPlayback = session.wasOverdub;
        this._pause(session);
      } else if (session.wasOverdub) {
        await this._startOverdubPlayback();
      }
    } catch (err) {
      if (startEntry.cancelled) return; // reported by the cancel
      // The take already ended (stopped while overdub playback was starting):
      // it had its complete or error event, and another take may be running,
      // which a daw-recording-error would reset the transport buttons under.
      const takeAlreadyEnded = startEntry.sessionCreated && !this._sessions.has(trackId);
      // Clean up partially-created session to prevent stuck isRecording state
      this._cleanupSession(trackId);
      if (!startEntry.sessionCreated) take.remove();
      console.warn('[dawcore] RecordingController: Failed to start recording: ' + String(err));
      if (!takeAlreadyEnded) this._dispatchRecordingError(trackId, err);
    } finally {
      // A cancelled start is out already, and a newer one may have its place.
      if (this._starting.get(trackId) === startEntry) this._starting.delete(trackId);
    }
  }

  /** Put a take on the arrangement, `starting`, for a track. */
  private _holdTake(trackId: string): HeldTake {
    const { source: phase, publish } = createValueSource<TakePhase>('starting');
    const remove = this._host._addTake?.({
      trackId,
      phase,
      pause: () => this.pauseRecording(),
      resume: () => this.resumeRecording(),
      // Playback is the caller's: Stop ends both.
      stop: () => this._stop(trackId, false),
    });
    return { publish, remove: () => remove?.() };
  }

  /** The user hears the existing tracks; a playback that runs already goes on. */
  private async _startOverdubPlayback(): Promise<void> {
    if (this._host.isPlaying !== true) await this._host.play?.();
  }

  private _cancelStart(trackId: string, entry: StartingEntry, reason: string): void {
    entry.cancelled = true;
    this._starting.delete(trackId);
    entry.take.remove();
    // No daw-recording-start will fire: the page hears how the start ended.
    this._dispatchRecordingError(trackId, new Error('Recording start cancelled: ' + reason));
  }

  /** The start that has no session yet. */
  private _entryInSetup(): StartingEntry | undefined {
    return [...this._starting.values()].find((entry) => !entry.sessionCreated);
  }

  /** Pause the take; one that is still starting starts paused. */
  pauseRecording(): void {
    const session = [...this._sessions.values()][0];
    if (session) {
      this._pause(session);
      return;
    }
    const starting = this._entryInSetup();
    if (starting) starting.held = true;
  }

  private _pause(session: RecordingSession): void {
    // Skip if the session is already on its way out — would otherwise
    // dispatch a pause event for a session about to be deleted.
    if (session.stopping) return;
    session.workletNode.port.postMessage({ command: 'pause' });
    this._isPaused = true;
    session.take.publish('paused');
    this._host.dispatchEvent(
      new CustomEvent<DawRecordingPauseDetail>('daw-recording-pause', {
        bubbles: true,
        composed: true,
        detail: { trackId: session.trackId },
      })
    );
  }

  resumeRecording(): void {
    const session = [...this._sessions.values()][0];
    if (!session) {
      const starting = this._entryInSetup();
      if (starting) starting.held = false;
      return;
    }
    if (session.stopping) return;
    session.workletNode.port.postMessage({ command: 'resume' });
    this._isPaused = false;
    session.take.publish('recording');
    this._host.dispatchEvent(
      new CustomEvent<DawRecordingResumeDetail>('daw-recording-resume', {
        bubbles: true,
        composed: true,
        detail: { trackId: session.trackId },
      })
    );
    if (session.owesPlayback) {
      session.owesPlayback = false;
      this._startOverdubPlayback().catch((err: unknown) => {
        console.warn('[dawcore] RecordingController: overdub playback failed: ' + String(err));
      });
    }
  }

  /** End and save the take; an overdub's playback, which the start began, stops too. */
  stopRecording(trackId?: string): Promise<void> {
    return this._stop(trackId, true);
  }

  private async _stop(trackId: string | undefined, stopsOverdub: boolean): Promise<void> {
    // Fall back to an in-flight start's trackId too — the stop button fires
    // with no id, and during the async start window there's no session yet.
    // (One take at a time: startRecording refuses a second track while a
    // session or a start is live, so there is one id to find.)
    const id = trackId ?? [...this._sessions.keys()][0] ?? [...this._starting.keys()][0];
    if (!id) return;

    const session = this._sessions.get(id);
    if (!session) {
      // startRecording is still in its async setup, which may never settle
      // (a context that does not resume): it is cancelled now, not after it.
      const starting = this._starting.get(id);
      if (starting && !starting.sessionCreated) {
        this._cancelStart(id, starting, 'stop requested before setup completed');
      }
      return;
    }

    // Re-entrant stop (stop-button double-click, unmount cleanup) during the
    // ack/drain window must not build a second AudioBuffer or dispatch a
    // second complete event — both callers observe the same in-flight stop.
    if (session.stopping) {
      return session.stopPromise ?? undefined;
    }
    // Block any further pause/resume/stop calls on this session — they could
    // race with the drain loop and dispatch events for a session that's
    // about to be deleted.
    session.stopping = true;
    session.take.publish('stopping');
    const stopPromise = this._finishStopRecording(id, session, stopsOverdub);
    session.stopPromise = stopPromise;
    return stopPromise;
  }

  private async _finishStopRecording(
    id: string,
    session: RecordingSession,
    stopsOverdub: boolean
  ): Promise<void> {
    try {
      await this._finalizeRecording(id, session, stopsOverdub);
    } catch (err) {
      // A throw anywhere in the stop pipeline (host.stop(), chunk
      // concatenation RangeError on a long take, AudioBuffer creation, clip
      // insertion) must not strand the session with stopping=true — that
      // wedges isRecording, keeps the mic graph connected, and leaves the
      // track playing muted. Resolve (not reject) and surface
      // the failure via daw-recording-error, matching the no-audio/too-short
      // error-path convention — fire-and-forget callers (stop button,
      // mic-unplug handler) only observe the event.
      const sessionWasActive = this._sessions.has(id);
      console.warn('[dawcore] RecordingController: Failed to finalize recording: ' + String(err));
      this._cleanupSession(id);
      this._host.requestUpdate();
      // If the session was already finalized, daw-recording-complete has
      // fired and the take was delivered — the throw came from clip
      // insertion. A daw-recording-error for the same take would contradict
      // the complete event, so only the warn above reports it.
      if (sessionWasActive) {
        this._dispatchRecordingError(id, err);
      }
    }
  }

  private async _finalizeRecording(
    id: string,
    session: RecordingSession,
    stopsOverdub: boolean
  ): Promise<void> {
    // Capture whether we were paused — pause already flushed the partial
    // buffer, so there's no full-buffer backlog to wait for on stop.
    const wasPaused = this._isPaused;
    this._isPaused = false;

    // Stop playback only if this was an overdub session
    if (stopsOverdub && session.wasOverdub) this._host.stop?.();

    // Send stop. If the recording was already paused, pause's flushBuffers()
    // already drained the partial buffer — no need to await the terminal
    // message (and the worklet's audio thread may have throttled back while
    // paused, making the round-trip slow / unreliable).
    if (wasPaused) {
      session.workletNode.port.postMessage({ command: 'stop' });
      // No ack await here — the paused audio thread may be throttled, making
      // the done round-trip slow/unreliable. But posting `stop` does NOT mean
      // earlier messages were delivered: the pause-time flush (and any
      // backlog) can still be in transit, so the queue must still be drained
      // or those chunks are silently dropped from the finalized clip.
      await this._drainWorkletQueue(session);
    } else {
      // Active recording: await the worklet's terminal flush so the partial
      // buffer at stop time isn't silently dropped.
      const stopAck = new Promise<void>((resolve) => {
        session.stopAckResolve = resolve;
      });
      let timeoutId: ReturnType<typeof setTimeout> | undefined;
      // Safety timeout (1s). Prevents infinite hang on a real failure
      // (worklet crashed, context closed). The drain loop below catches any
      // straggler flush messages that were queued before the timeout fired,
      // so this is purely a circuit breaker — not a data-correctness budget.
      const timeout = new Promise<void>((resolve) => {
        timeoutId = setTimeout(resolve, 1000);
      });
      session.workletNode.port.postMessage({ command: 'stop' });
      await Promise.race([stopAck, timeout]);
      clearTimeout(timeoutId);
      session.stopAckResolve = null;

      await this._drainWorkletQueue(session);
    }
    session.source.disconnect();
    session.workletNode.disconnect();

    // Remove mic-unplug listener
    this._removeTrackEndedListener(session);

    // Build AudioBuffer from accumulated chunks
    if (session.totalSamples === 0) {
      this._abandonFinalize(id, session, 'No audio data captured');
      return;
    }
    const stopCtx = this._host.audioContext;
    const channelData = session.chunks.map((chunkArr) => concatenateAudioData(chunkArr));
    const audioBuffer = createAudioBuffer(
      stopCtx,
      channelData,
      session.captureSampleRate,
      session.channelCount
    );

    // Latency compensation: use the offset computed at start time
    const latencyOffsetSamples = session.latencySamples;
    const effectiveDuration = Math.max(0, audioBuffer.length - latencyOffsetSamples);

    if (effectiveDuration === 0) {
      this._abandonFinalize(
        id,
        session,
        'Recording too short for latency compensation',
        'Recording too short to save'
      );
      return;
    }

    // Dispatch cancelable event
    const event = new CustomEvent<DawRecordingCompleteDetail>('daw-recording-complete', {
      bubbles: true,
      composed: true,
      cancelable: true,
      detail: {
        trackId: id,
        audioBuffer,
        start: session.start,
        duration: effectiveDuration / audioBuffer.sampleRate,
        offset: latencyOffsetSamples / audioBuffer.sampleRate,
      },
    });
    const notPrevented = this._host.dispatchEvent(event);

    // Clean up session
    this._sessions.delete(id);
    session.take.remove();
    this._host.requestUpdate();

    if (notPrevented) {
      this._createClipFromRecording(
        id,
        audioBuffer,
        session.start,
        effectiveDuration / audioBuffer.sampleRate,
        latencyOffsetSamples / audioBuffer.sampleRate,
        session.clipName
      );
    }
  }

  /** Drain the event-loop queue of pending worklet flush messages. During
   * recording the worklet posts a flush every ~16ms; if main was slower,
   * messages back up. Yield repeatedly until session.totalSamples stabilizes
   * (no new messages processed) for several consecutive ticks — at that
   * point the queue is empty and chunks are complete. */
  private async _drainWorkletQueue(session: RecordingSession): Promise<void> {
    let lastSamples = -1;
    let stable = 0;
    for (let i = 0; i < 50; i++) {
      if (session.totalSamples === lastSamples) {
        if (++stable >= 3) break;
      } else {
        stable = 0;
        lastSamples = session.totalSamples;
      }
      await new Promise<void>((r) => setTimeout(r, 5));
    }
  }

  // Session fields are mutated in place on the hot path (~60fps worklet messages).
  // This is intentional — creating new session objects + Map entries per message
  // would cause significant GC pressure. Mutations are confined to the controller's
  // private map and do not affect Lit's reactive rendering.
  private _onWorkletMessage(trackId: string, data: unknown) {
    const session = this._sessions.get(trackId);
    if (!session) return;

    const { channels, done } = data as { channels: Float32Array[]; done?: boolean };

    // Resolve the stop barrier in a finally block so a throw in peak generation
    // (e.g. samplesPerPixel=0 transient, host shadowRoot churn) doesn't strand
    // the await in stopRecording for the full 1000ms safety timeout.
    try {
      const hasSamples = !!(
        channels &&
        channels.length > 0 &&
        channels[0] &&
        channels[0].length > 0
      );
      if (!hasSamples) return;
      this._processWorkletSamples(trackId, session, channels);
    } finally {
      if (done && session.stopAckResolve) {
        const resolve = session.stopAckResolve;
        session.stopAckResolve = null;
        resolve();
      }
    }
  }

  private _processWorkletSamples(
    trackId: string,
    session: RecordingSession,
    channels: Float32Array[]
  ) {
    // Capture pre-increment value for appendPeaks
    const samplesProcessedBefore = session.totalSamples;

    // Accumulate chunks per channel — always do this, even during stop,
    // so the AudioBuffer captures every sample.
    for (let ch = 0; ch < session.channelCount; ch++) {
      if (channels[ch]) {
        session.chunks[ch].push(channels[ch]);
      }
    }
    session.totalSamples += channels[0].length;

    // If stop is already in flight, skip peak generation and live-preview
    // waveform updates. The recording is ending; the AudioBuffer's final
    // peaks will be regenerated by the consumer. Skipping this drains the
    // backlog of queued flush messages faster, getting us to the terminal
    // `done` message sooner.
    if (session.stopAckResolve !== null) return;

    // Generate peaks per channel and update live preview waveforms
    for (let ch = 0; ch < session.channelCount; ch++) {
      if (!channels[ch]) continue;
      const oldPeakCount = Math.floor(session.peaks[ch].length / 2);
      (session.peaks as (Int8Array | Int16Array)[])[ch] = appendPeaks(
        session.peaks[ch],
        channels[ch],
        // Render-space scale — in beats mode this differs from
        // samplesPerPixel, and the preview container is laid out in
        // render space (see RecordingHost.renderSamplesPerPixel).
        this._host.renderSamplesPerPixel,
        samplesProcessedBefore,
        session.bits
      );
      const newPeakCount = Math.floor(session.peaks[ch].length / 2);

      // Update live preview waveform — host is already & HTMLElement so shadowRoot is typed
      const waveformSelector = `daw-waveform[data-recording-track="${trackId}"][data-recording-channel="${ch}"]`;
      const waveformEl = this._host.shadowRoot?.querySelector(
        waveformSelector
      ) as DawWaveformElement | null;
      if (waveformEl) {
        if (session.isFirstMessage) {
          waveformEl.peaks = session.peaks[ch];
        } else {
          waveformEl.setPeaksQuiet(session.peaks[ch]);
          waveformEl.updatePeaks(Math.max(0, oldPeakCount - 1), newPeakCount);
        }
      }
    }

    session.isFirstMessage = false;

    // Throttle requestUpdate — only when container width needs to grow
    const newPixelWidth = Math.floor(session.totalSamples / this._host.renderSamplesPerPixel);
    const oldPixelWidth = Math.floor(
      (session.totalSamples - channels[0].length) / this._host.renderSamplesPerPixel
    );
    if (newPixelWidth > oldPixelWidth) {
      this._host.requestUpdate();
    }
  }

  private _createClipFromRecording(
    trackId: string,
    audioBuffer: AudioBuffer,
    start: number,
    duration: number,
    offset = 0,
    clipName?: string
  ) {
    if (typeof this._host._addRecordedClip === 'function') {
      this._host._addRecordedClip(trackId, audioBuffer, start, duration, offset, clipName);
    } else {
      console.warn(
        '[dawcore] RecordingController: host does not implement _addRecordedClip — clip not created for track "' +
          trackId +
          '"'
      );
    }
  }

  private _removeTrackEndedListener(session: RecordingSession) {
    this._trackEndedListeners.get(session)?.abort();
    this._trackEndedListeners.delete(session);
  }

  private _dispatchRecordingError(trackId: string, error: unknown) {
    this._host.dispatchEvent(
      new CustomEvent<DawRecordingErrorDetail>('daw-recording-error', {
        bubbles: true,
        composed: true,
        detail: { trackId, error },
      })
    );
  }

  /** Shared teardown for finalize paths that end without a take (no data
   * captured / too short after latency compensation): drop the session and its
   * take, and notify via daw-recording-error so record buttons reset
   * their state. */
  private _abandonFinalize(
    id: string,
    session: RecordingSession,
    warnMessage: string,
    errorMessage: string = warnMessage
  ) {
    console.warn('[dawcore] RecordingController: ' + warnMessage);
    this._sessions.delete(id);
    session.take.remove();
    this._host.requestUpdate();
    this._dispatchRecordingError(id, new Error(errorMessage));
  }

  /** @param notifyError dispatch daw-recording-error after cleanup — used by
   * disposal paths that would otherwise discard the session silently. The
   * startRecording catch path passes false (it dispatches its own error). */
  private _cleanupSession(trackId: string, notifyError = false) {
    const session = this._sessions.get(trackId);
    if (!session) return;
    try {
      this._removeTrackEndedListener(session);
      session.workletNode.port.postMessage({ command: 'stop' });
      session.source.disconnect();
      session.workletNode.disconnect();
    } catch (err) {
      console.warn(
        '[dawcore] RecordingController: disconnect error during cleanup for track "' +
          trackId +
          '": ' +
          String(err)
      );
    }
    this._sessions.delete(trackId);
    session.take.remove();
    // A leftover pause flag would misreport isPaused for the next session
    // and send its stop down the no-ack fast path.
    this._isPaused = false;
    if (notifyError) {
      this._dispatchRecordingError(
        trackId,
        new Error('Recording cancelled: editor was disconnected mid-recording')
      );
    }
  }
}
