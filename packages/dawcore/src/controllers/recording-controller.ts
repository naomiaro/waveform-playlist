import type { ReactiveController, ReactiveControllerHost } from 'lit';
import type { Bits, TrackId } from '@waveform-playlist/core';
import type { DawWaveformElement } from '../elements/daw-waveform';
import { addRecordingWorkletModule } from '@waveform-playlist/worklets';
import {
  appendPeaks,
  askToStart,
  concatenateAudioData,
  createAudioBuffer,
  createValueSource,
  microphoneRefusal,
  needsResume,
  generatePeaks,
  latencySamples,
  peaksScaleAtZoom,
  sampleLineZoom,
} from '@waveform-playlist/core';
import { announceFailure, takeSkip, takeNotSaved, takePosition } from '@waveform-playlist/engine';
import type { Arrangement, RecordingTake, TakePhase } from '@waveform-playlist/engine';
import type {
  DawRecordingStartDetail,
  DawRecordingCompleteDetail,
  DawRecordingErrorDetail,
} from '../events';

export interface RecordingOptions {
  trackId?: TrackId;
  bits?: 8 | 16;
  /** Fallback channel count when stream doesn't report one via getSettings(). Must be 1 or 2. */
  channelCount?: 1 | 2;
  /** Start playback with the take, so the user hears the existing tracks. */
  overdub?: boolean;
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
  readonly trackId: TrackId;
  readonly stream: MediaStream;
  readonly source: { disconnect(): void; connect(dest: unknown): void };
  readonly workletNode: { port: MessagePort; disconnect(): void };
  readonly chunks: Float32Array[][];
  totalSamples: number;
  /** Cut at `peaksScale`, in samples as captured; `fitTakePeaks` fits them to
   *  a view at another rate. */
  readonly peaks: (Int8Array | Int16Array)[];
  /** Samples per peak: the zoom, at the capture's rate (`_peaksScale`). */
  peaksScale: number;
  /** Where the take starts on the timeline, in seconds. */
  readonly start: number;
  readonly channelCount: number;
  /** Sample rate of the AudioContext the worklet captured at. The finalized
   * AudioBuffer must be labeled with THIS rate — the host's sticky
   * effectiveSampleRate can lag after a context swap, mislabeling the take
   * (~8.9% off-speed for 44.1k vs 48k). */
  readonly captureSampleRate: number;
  /** The context the take is recorded with. An editor that leaves the page lets
   *  go of its adapter while the take is still being saved. */
  readonly context: BaseAudioContext;
  readonly bits: Bits;
  isFirstMessage: boolean;
  /** Samples skipped at the start of the take, in the preview and the clip
   *  (engine's `takeSkip`): the latency, and what was captured before the
   *  playback began. */
  latencySamples: number;
  /** The same in seconds, for a view at another rate. */
  latency: number;
  /** Display name for the take (preview header + finalized clip name). */
  readonly clipName?: string;
  readonly take: ControlledTake;
  /** Set during stopRecording, cleared by the done message from the worklet. */
  stopAckResolve: (() => void) | null;
}

/** Readonly view of a recording session for external consumers. */
export type ReadonlyRecordingSession = Readonly<
  Omit<RecordingSession, 'chunks' | 'peaks' | 'latencySamples' | 'take' | 'context'>
> & {
  readonly latencySamples: number;
  readonly chunks: ReadonlyArray<ReadonlyArray<Float32Array>>;
  readonly peaks: ReadonlyArray<Int8Array | Int16Array>;
};

/** The audio of a take, and where it goes on the timeline. */
type RecordedAudio = Omit<DawRecordingCompleteDetail, 'trackId'>;

/** What the host needs of a take that has ended to put its clip in. */
export interface SavedTake {
  /** Where the take was started: it is saved there, also when the editor plays
   *  another one since (#1294). */
  readonly arrangement: Arrangement;
  readonly trackName: string;
  /** As the arrangement has it: which take a failure to save it is about. */
  readonly held: RecordingTake;
  /** Lets the take go, once its clip is in or is known to be lost: before the
   *  events that say so, whose listener may remove the track. */
  release(): void;
}

/** Narrow interface for the host editor. */
export interface RecordingHost extends ReactiveControllerHost {
  readonly audioContext: AudioContext;
  readonly samplesPerPixel: number;
  /** Render-space samples-per-pixel. On even bars this
   * follows the tempo and differs from samplesPerPixel — live-preview peaks
   * must be generated at THIS scale or the drawn waveform disagrees with the
   * preview container's width/position. */
  readonly renderSamplesPerPixel: number;
  /** The zoom that was rounded up to it. */
  readonly _exactSpp: number;
  readonly effectiveSampleRate: number;
  readonly shadowRoot: ShadowRoot | null;
  /** The arrangement played now; a take keeps the one it was started on. */
  readonly _arrangement: Arrangement;
  _addRecordedClip?(
    trackId: TrackId,
    buf: AudioBuffer,
    start: number,
    duration: number,
    offset?: number,
    clipName?: string,
    take?: SavedTake
  ): Promise<void>;
  /** Put the take on the arrangement (#1294), where the playback controls
   *  reach it and its track plays muted (#843): a punch-in replaces what it
   *  overlaps, which must not play under it. Returns what removes it. */
  _addTake?(take: RecordingTake): () => void;
  /** An overdub's playback. The host stops it when the take ends (it follows
   *  the takes of its arrangement), and ignores a second play during a take. */
  play?(): Promise<void>;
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

/** One take, from the call to startRecording until it is saved or dropped:
 * the controller's side of the `RecordingTake` on the arrangement. */
interface ControlledTake {
  readonly trackId: TrackId;
  /** The take is saved here, whatever the editor plays since. */
  readonly arrangement: Arrangement;
  /** The track's name as the take started: for a report once the track is gone. */
  readonly trackName: string;
  /** null until the capture is set up. From then on the session itself says
   * whether the take is running. */
  session: RecordingSession | null;
  /** Set by a stop or a disconnect during the setup: the start was reported
   * as cancelled and is no longer in _starting, so it ends silently after its
   * awaits. */
  cancelled: boolean;
  /** The one end of the take, set as soon as it begins to end: a second stop
   * returns it, also once the take is over. */
  ended: Promise<void> | null;
  /** When its first sample was captured, from the worklet's messages. */
  captureStart: ReturnType<RecordingTake['captureStart']>;
  /** What the arrangement holds. */
  readonly held: RecordingTake;
  publish(phase: TakePhase): void;
  /** Takes it off the arrangement. */
  release: () => void;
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
  private _starting = new Map<string, ControlledTake>();
  /** The takes that are ending: their sessions go before their clips are in,
   *  and a stop still waits for them. */
  private _ending = new Set<ControlledTake>();
  /** True between hostDisconnected and hostConnected. An in-flight
   * startRecording consults this after its awaits so a teardown mid-setup
   * doesn't leak a live capture session on a detached editor. */
  private _hostDisconnected = false;
  private _workletLoadedCtx: AudioContext | null = null;

  constructor(host: RecordingHost & HTMLElement) {
    this._host = host;
    host.addController(this);
  }

  hostConnected() {
    this._hostDisconnected = false;
  }

  hostDisconnected() {
    this._hostDisconnected = true;
    for (const take of [...this._starting.values()]) {
      if (!take.session) this._cancelStart(take, 'editor was disconnected during setup');
    }
    for (const session of [...this._sessions.values()]) {
      // The arrangement outlives the element: the take ends and is saved as on
      // any stop, with the audio the worklet has not delivered yet, as React's
      // on an unmount. The editor lets go of its adapter, whose context runs on.
      void this._end(session.take);
    }
    this._workletLoadedCtx = null;
  }

  get isRecording(): boolean {
    // The start window counts: <daw-stop-button> gates stopRecording() on
    // this getter, so excluding it would make the stop-during-start cancel
    // path unreachable from the stop button. A start that has made its
    // session is counted through _sessions: once that take was stopped,
    // nothing records, also while its overdub playback is still starting.
    return this._sessions.size > 0 || [...this._starting.values()].some((take) => !take.session);
  }

  /** A take has begun to capture and is not saved yet, on any arrangement. */
  get holdsCapture(): boolean {
    return this._sessions.size > 0;
  }

  /** The session to draw on a track. One whose arrangement was swapped out is
   *  only being saved: a track of the same id is another track. */
  getSession(trackId: TrackId): ReadonlyRecordingSession | undefined {
    const session = this._sessions.get(trackId);
    return session?.take.arrangement === this._host._arrangement ? session : undefined;
  }

  /**
   * Whether a start on `trackId` is refused, with the warning that says why.
   * One take records at a time: the editor's stopRecording() names no track,
   * so a take on a second track could not be stopped on its own (simultaneous
   * takes are #471). A start that already made its session and is only
   * waiting for overdub playback does not block another track: its take is
   * in `_sessions` while it runs, and gone once it was stopped.
   */
  refusesStart(trackId: TrackId | null): boolean {
    if (trackId !== null && (this._sessions.has(trackId) || this._starting.has(trackId))) {
      console.warn('[dawcore] RecordingController: Already recording on track "' + trackId + '"');
      return true;
    }
    const startingWithoutSession = [...this._starting]
      .filter(([, take]) => !take.session)
      .map(([id]) => id);
    const runningTrackId = [...this._sessions.keys(), ...startingWithoutSession][0];
    if (runningTrackId === undefined) return false;
    console.warn(
      '[dawcore] RecordingController: A take is running on track "' +
        runningTrackId +
        '"; recording on ' +
        (trackId === null ? 'no selected track' : 'track "' + trackId + '"') +
        ' was not started. Stop the running take first: one take records at a time.'
    );
    return true;
  }

  /** The editor chose the track and checked that a take may start. */
  async startRecording(
    stream: MediaStream,
    options: RecordingOptions & { trackId: TrackId }
  ): Promise<void> {
    const { trackId } = options;
    if (this.refusesStart(trackId)) return;
    const take = this._createTake(trackId);
    this._starting.set(trackId, take);

    const bits: Bits = options.bits ?? 16;

    try {
      this._holdTake(take);

      const rawCtx = this._host.audioContext;

      // A suspended context delivers no samples while the UI shows recording
      // (worklet process() never runs). Resume before wiring the capture
      // graph — parity with the React hook, which resumes at record start.
      // Every start waits here, also one with nothing to resume or load: what
      // the page does to the microphone right after the press is seen below.
      // Asked first, in the task of the press: a refused resume stays pending.
      askToStart(rawCtx);
      await (needsResume(rawCtx) ? rawCtx.resume() : undefined);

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
      if (take.cancelled) return;
      if (this._hostDisconnected) {
        this._cancelStart(take, 'editor was disconnected during setup');
        return;
      }
      // The microphone can have ended meanwhile: a take on it records silence.
      const lost = microphoneRefusal(stream, true);
      if (lost) throw lost;

      // Detect channel count from stream (not source.channelCount — defaults to 2 per spec).
      // Fall back to user-provided channelCount option, then 1.
      const detectedChannelCount = stream.getAudioTracks()[0]?.getSettings()?.channelCount;
      if (detectedChannelCount === undefined && options.channelCount !== undefined) {
        console.warn(
          '[dawcore] Could not detect stream channel count, using fallback: ' + options.channelCount
        );
      }
      const channelCount = detectedChannelCount ?? options.channelCount ?? 1;

      // The playhead as the capture begins (the page's play() may have begun
      // while the take was starting), on a whole sample of the editor's rate
      // (as the preview is drawn).
      const rate = this._host.effectiveSampleRate;
      const start = Math.floor(takePosition(take.arrangement) * rate) / rate;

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
        peaksScale: this._peaksScale(rawCtx.sampleRate),
        start,
        channelCount,
        captureSampleRate: rawCtx.sampleRate,
        context: rawCtx,
        bits,
        isFirstMessage: true,
        latencySamples: 0,
        latency: 0,
        clipName: options.clipName,
        take,
        stopAckResolve: null,
      };
      this._sessions.set(trackId, session);
      take.session = session;

      // dawcore CLAUDE.md: wire onmessage BEFORE source.connect() and postMessage start
      workletNode.port.onmessage = (e: MessageEvent) => {
        this._onWorkletMessage(session, e.data);
      };
      source.connect(workletNode);
      workletNode.port.postMessage({ command: 'start', channelCount });

      // Attach mic-unplug listener (stored in session for cleanup)
      if (audioTrack) {
        const listener = new AbortController();
        this._trackEndedListeners.set(session, listener);
        const onEnded = () => {
          // The take is kept up to here: why it ended is what is told.
          const error = new Error('The microphone was disconnected or its permission was revoked.');
          announceFailure(this._host._arrangement, { what: 'microphone', error });
          void this._end(take);
        };
        audioTrack.addEventListener('ended', onEnded, { signal: listener.signal });
      }

      // The take captures from here on, and its track plays muted, before the
      // overdub playback below so the track never blips.
      take.publish('recording');

      this._host.dispatchEvent(
        new CustomEvent<DawRecordingStartDetail>('daw-recording-start', {
          bubbles: true,
          composed: true,
          detail: { trackId, stream },
        })
      );

      this._host.requestUpdate();

      // A listener of the phase or of the event may have stopped the take.
      if (options.overdub && !take.ended) await this._playOverdub(take);
    } catch (err) {
      if (take.cancelled) return; // reported by the cancel
      // The take already ended (stopped by a listener of its start): it had its
      // complete or error event, and another take may be running, which a
      // daw-recording-error would reset the transport buttons under.
      const takeAlreadyEnded = take.ended !== null;
      if (!takeAlreadyEnded) {
        // Clean up a partially-created session to prevent stuck isRecording state
        if (take.session) this._cleanupSession(take.session);
        else this._letGo(take);
      }
      console.warn('[dawcore] RecordingController: Failed to start recording: ' + String(err));
      if (!takeAlreadyEnded) this._recordingFailed(take, err);
    } finally {
      // A cancelled start is out already, and a newer one may have its place.
      if (this._starting.get(trackId) === take) this._starting.delete(trackId);
    }
  }

  /** A playback that fails ends and saves the take, as every stop of playback
   *  (maintainer, #1294). The editor's `play()` does both itself and reports
   *  the error (`daw-error`); this is for a host whose `play()` rejects. */
  private async _playOverdub(take: ControlledTake): Promise<void> {
    try {
      await this._host.play?.();
    } catch (err) {
      console.warn('[dawcore] RecordingController: The overdub could not play: ' + String(err));
      await this._end(take);
    }
  }

  private _createTake(trackId: TrackId): ControlledTake {
    const { source: phase, publish } = createValueSource<TakePhase>('starting');
    const arrangement = this._host._arrangement;
    const take: ControlledTake = {
      trackId,
      arrangement,
      trackName: arrangement.getTracks().find((t) => t.id === trackId)?.name ?? '',
      session: null,
      cancelled: false,
      ended: null,
      publish,
      release: () => {},
      captureStart: null,
      held: {
        trackId,
        phase,
        captureStart: () => take.captureStart,
        stop: () => this._end(take),
      },
    };
    return take;
  }

  /** Put the take on the arrangement, `starting`. */
  private _holdTake(take: ControlledTake): void {
    const release = this._host._addTake?.(take.held);
    if (!release) return;
    // Ended by a listener as it was added, before there was a `release`.
    if (take.ended) release();
    else take.release = release;
  }

  /** The take is over, however it ended: off the arrangement, and a later stop
   * finds its end. */
  private _letGo(take: ControlledTake): void {
    take.ended ??= Promise.resolve();
    // What follows the takes (the host stops an overdub's playback) sees it end
    // as it sees a stopped one.
    take.publish('stopping');
    const { release } = take;
    take.release = () => {}; // once
    release();
  }

  private _cancelStart(take: ControlledTake, reason: string): void {
    take.cancelled = true;
    this._starting.delete(take.trackId);
    this._letGo(take);
    // No daw-recording-start will fire: the page hears how the start ended.
    // No failure to a screen reader: a Stop or a removal asked for it.
    this._dispatchRecordingError(take.trackId, new Error('Recording start cancelled: ' + reason));
  }

  /**
   * End and save the take; one that is still starting is cancelled. Resolves
   * when its clip is on the track or it is known to be lost, also for a take
   * that was stopped before (by a button, an unplugged microphone): its track
   * can be removed then.
   */
  async stopRecording(trackId?: TrackId): Promise<void> {
    // Fall back to an in-flight start too: the stop button fires with no id,
    // and during the async start window there's no session yet.
    // (One take at a time: startRecording refuses a second track while a
    // session or a start is live, so there is one to find.)
    const id = trackId ?? [...this._sessions.keys()][0] ?? [...this._starting.keys()][0];
    const take =
      id === undefined ? undefined : (this._sessions.get(id)?.take ?? this._starting.get(id));
    if (take) void this._end(take);
    const ending = [...this._ending].filter((t) => trackId === undefined || t.trackId === trackId);
    await Promise.all(ending.map((t) => t.ended));
  }

  /**
   * The one end of a take. A second stop (a double click, a stop from a
   * listener of this one) must not build a second AudioBuffer or dispatch a
   * second complete event, and one that comes after the end must not reach
   * the take that followed: all get the same promise.
   */
  private _end(take: ControlledTake): Promise<void> {
    if (take.ended) return take.ended;
    let settle = () => {};
    // Before anything is told of it: a listener may stop it again.
    take.ended = new Promise<void>((resolve) => (settle = resolve));
    const { session, ended } = take;
    if (session) {
      this._ending.add(take);
      take.publish('stopping');
      void this._finishStopRecording(take.trackId, session).finally(() => {
        this._ending.delete(take);
        settle();
      });
    } else {
      // startRecording is still in its async setup, which may never settle
      // (a context that does not resume): it is cancelled now, not after it.
      this._cancelStart(take, 'stop requested before setup completed');
      settle();
    }
    return ended;
  }

  private async _finishStopRecording(id: TrackId, session: RecordingSession): Promise<void> {
    try {
      await this._awaitLastSamples(session);
      await this._saveRecording(id, session);
    } catch (err) {
      // A throw anywhere in the stop pipeline (chunk concatenation
      // RangeError on a long take, AudioBuffer creation, clip insertion)
      // must not strand the session — that
      // wedges isRecording, keeps the mic graph connected, and leaves the
      // track playing muted. Resolve (not reject) and surface
      // the failure via daw-recording-error, matching the no-audio/too-short
      // error-path convention — fire-and-forget callers (stop button,
      // mic-unplug handler) only observe the event.
      // (One while the clip is made is _createClipFromRecording's.)
      const sessionWasActive = this._sessions.get(id) === session;
      console.warn('[dawcore] RecordingController: Failed to finalize recording: ' + String(err));
      if (sessionWasActive) this._cleanupSession(session);
      this._host.requestUpdate();
      if (sessionWasActive) this._recordingFailed(session.take, err);
    }
  }

  /** Stops the capture and waits for the worklet's terminal flush, so the
   * partial buffer at stop time isn't silently dropped. */
  private async _awaitLastSamples(session: RecordingSession): Promise<void> {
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

  /** The captured audio becomes a clip. */
  private async _saveRecording(id: TrackId, session: RecordingSession): Promise<void> {
    session.source.disconnect();
    session.workletNode.disconnect();

    // Remove mic-unplug listener
    this._removeTrackEndedListener(session);

    // Build AudioBuffer from accumulated chunks
    if (session.totalSamples === 0) {
      this._abandonFinalize(id, session, 'No audio data captured');
      return;
    }
    const channelData = session.chunks.map((chunkArr) => concatenateAudioData(chunkArr));
    const audioBuffer = createAudioBuffer(
      session.context as AudioContext,
      channelData,
      session.captureSampleRate,
      session.channelCount
    );

    // What was captured before the playback began (a count-in), and how late the
    // playback was heard: kept in the audio, before the clip's offset.
    const skippedSamples = session.latencySamples;
    const effectiveDuration = Math.max(0, audioBuffer.length - skippedSamples);

    if (effectiveDuration === 0) {
      this._abandonFinalize(
        id,
        session,
        'Recording too short: it ended before anything played was heard',
        'Recording was too short to save. Try recording for longer.'
      );
      return;
    }

    const recorded: RecordedAudio = {
      audioBuffer,
      start: session.start,
      duration: effectiveDuration / audioBuffer.sampleRate,
      offset: skippedSamples / audioBuffer.sampleRate,
    };
    const { take } = session;
    // An Undo may take the track of a take away (maintainer, 2026-12-24): lost
    // when it is not back by now, and no complete event reads as a saved take.
    if (!take.arrangement.getTracks().some((t) => t.id === id)) {
      const error = takeNotSaved(take.trackName);
      console.warn('[dawcore] ' + error.message);
      this._sessions.delete(id);
      this._letGo(take);
      this._host.requestUpdate();
      this._recordingFailed(take, error, recorded);
      return;
    }

    // Dispatch cancelable event
    const event = new CustomEvent<DawRecordingCompleteDetail>('daw-recording-complete', {
      bubbles: true,
      composed: true,
      cancelable: true,
      detail: { trackId: id, ...recorded },
    });
    const notPrevented = this._host.dispatchEvent(event);

    // Clean up session
    this._sessions.delete(id);
    this._host.requestUpdate();

    try {
      // The take has ended once its clip is on the track, which stays until
      // then (`arrangement.takeTrackIds`) and plays muted.
      if (notPrevented) await this._createClipFromRecording(id, recorded, session);
    } finally {
      this._letGo(take);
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
  private _onWorkletMessage(session: RecordingSession, data: unknown) {
    const { trackId } = session;
    // Not the late audio of a take that is over, also with a new one on its track.
    if (this._sessions.get(trackId) !== session) return;

    const { channels, startTime, done } = data as {
      channels: Float32Array[];
      startTime?: number | null;
      done?: boolean;
    };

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
      if (startTime != null) {
        session.take.captureStart = { context: session.context, time: startTime };
      }
      this._processWorkletSamples(trackId, session, channels);
    } finally {
      if (done && session.stopAckResolve) {
        const resolve = session.stopAckResolve;
        session.stopAckResolve = null;
        resolve();
      }
    }
  }

  /** The scale to cut the preview at, at the rate of the capture: a peak for each
   *  sample where the page's exact zoom draws a line, as the finished clip does,
   *  else the zoom rounded up to whole samples (even bars), as the bars are. */
  private _peaksScale(captureRate: number): number {
    const { renderSamplesPerPixel, _exactSpp, effectiveSampleRate } = this._host;
    const isLine = sampleLineZoom(1, _exactSpp, effectiveSampleRate, captureRate) !== undefined;
    return isLine ? 1 : peaksScaleAtZoom(renderSamplesPerPixel, effectiveSampleRate, captureRate);
  }

  private _processWorkletSamples(
    trackId: TrackId,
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

    // Read while playback runs, which it does not when the take is saved.
    const latencyBefore = session.latencySamples;
    session.latency = takeSkip(session.take.arrangement, session.take.held);
    session.latencySamples = latencySamples(session.latency, session.captureSampleRate);

    // If stop is already in flight, skip peak generation and live-preview
    // waveform updates. The recording is ending; the AudioBuffer's final
    // peaks will be regenerated by the consumer. Skipping this drains the
    // backlog of queued flush messages faster, getting us to the terminal
    // `done` message sooner.
    if (session.stopAckResolve !== null) return;

    // The zoom or the editor's rate (an adapter set during the take) changed:
    // the peaks so far were cut for the old one.
    const peaksScale = this._peaksScale(session.captureSampleRate);
    if (peaksScale !== session.peaksScale) {
      session.peaksScale = peaksScale;
      session.chunks.forEach((chunks, ch) => {
        (session.peaks as (Int8Array | Int16Array)[])[ch] = generatePeaks(
          concatenateAudioData(chunks),
          peaksScale,
          session.bits
        );
      });
      session.isFirstMessage = true;
      this._host.requestUpdate();
      return;
    }

    // At another rate than the take's the editor draws them fitted to its
    // pixels, all of them again.
    const isFitted = session.captureSampleRate !== this._host.effectiveSampleRate;
    // The pixels the editor leaves out of the preview.
    const skippedPeaks = Math.floor(session.latencySamples / peaksScale);
    const isShifted = skippedPeaks !== Math.floor(latencyBefore / peaksScale);

    // Generate peaks per channel and update live preview waveforms
    for (let ch = 0; ch < session.channelCount; ch++) {
      if (!channels[ch]) continue;
      const oldPeakCount = Math.floor(session.peaks[ch].length / 2);
      (session.peaks as (Int8Array | Int16Array)[])[ch] = appendPeaks(
        session.peaks[ch],
        channels[ch],
        peaksScale,
        samplesProcessedBefore,
        session.bits
      );
      const newPeakCount = Math.floor(session.peaks[ch].length / 2);

      if (isFitted) continue;

      // Update live preview waveform — host is already & HTMLElement so shadowRoot is typed
      const waveformSelector = `daw-waveform[data-recording-track="${trackId}"][data-recording-channel="${ch}"]`;
      const waveformEl = this._host.shadowRoot?.querySelector(
        waveformSelector
      ) as DawWaveformElement | null;
      if (waveformEl) {
        const shown = session.peaks[ch].subarray(skippedPeaks * 2);
        // Another part of the take than before: all of it is drawn again.
        if (session.isFirstMessage || isShifted) {
          waveformEl.peaks = shown;
        } else {
          waveformEl.setPeaksQuiet(shown);
          waveformEl.updatePeaks(
            Math.max(0, oldPeakCount - 1 - skippedPeaks),
            newPeakCount - skippedPeaks
          );
        }
      }
    }

    session.isFirstMessage = false;

    // Throttle requestUpdate — only when the preview's width changes: it grows
    // with the take, is less once the browser knows the latency to skip, and is 0
    // until the bar of a count-in.
    const toView = this._host.effectiveSampleRate / session.captureSampleRate;
    const widthOf = (samples: number, latency: number) =>
      Math.floor((Math.max(0, samples - latency) * toView) / this._host.renderSamplesPerPixel);
    if (
      widthOf(session.totalSamples, session.latencySamples) !==
      widthOf(samplesProcessedBefore, latencyBefore)
    ) {
      this._host.requestUpdate();
    }
  }

  private async _createClipFromRecording(
    trackId: TrackId,
    { audioBuffer, start, duration, offset }: RecordedAudio,
    { clipName, take }: RecordingSession
  ): Promise<void> {
    if (typeof this._host._addRecordedClip === 'function') {
      // Its clip is in, or its loss is told.
      let isSettled = false;
      try {
        await this._host._addRecordedClip(trackId, audioBuffer, start, duration, offset, clipName, {
          arrangement: take.arrangement,
          trackName: take.trackName,
          held: take.held,
          release: () => {
            isSettled = true;
            this._letGo(take);
          },
        });
      } catch (err) {
        console.warn('[dawcore] RecordingController: Failed to add the recording: ' + String(err));
        if (isSettled) return;
        // On no track, after the complete event: the page gets the audio again.
        this._letGo(take);
        const error = takeNotSaved(take.trackName, err);
        this._recordingFailed(take, error, { audioBuffer, start, duration, offset });
      }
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

  /** A take that failed: the page is told, with the audio of one that was
   * recorded, and a screen reader. */
  private _recordingFailed(take: ControlledTake, error: unknown, recorded?: RecordedAudio) {
    this._dispatchRecordingError(take.trackId, error, recorded);
    announceFailure(this._host._arrangement, {
      what: 'recording',
      error: error instanceof Error ? error : new Error(String(error)),
      take: take.held,
    });
  }

  private _dispatchRecordingError(trackId: TrackId, error: unknown, recorded?: RecordedAudio) {
    this._host.dispatchEvent(
      new CustomEvent<DawRecordingErrorDetail>('daw-recording-error', {
        bubbles: true,
        composed: true,
        detail: { trackId, error, ...recorded },
      })
    );
  }

  /** Shared teardown for finalize paths that end without a take (no data
   * captured / too short after latency compensation): drop the session and its
   * take, and notify via daw-recording-error so record buttons reset
   * their state. */
  private _abandonFinalize(
    id: TrackId,
    session: RecordingSession,
    warnMessage: string,
    errorMessage: string = warnMessage
  ) {
    console.warn('[dawcore] RecordingController: ' + warnMessage);
    this._sessions.delete(id);
    this._letGo(session.take);
    this._host.requestUpdate();
    this._recordingFailed(session.take, new Error(errorMessage));
  }

  /** Drop a session with nothing saved; the caller reports why. */
  private _cleanupSession(session: RecordingSession) {
    const { trackId } = session;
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
    this._letGo(session.take);
  }
}
