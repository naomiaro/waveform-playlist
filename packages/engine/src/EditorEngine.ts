/**
 * EditorEngine — Stateful, framework-agnostic timeline engine.
 *
 * Composes an Arrangement (the tracks, the mix, the undo history and
 * transactions) with an event emitter and optional PlayoutAdapter for audio
 * playback delegation. A track method calls the arrangement; the engine
 * subscribes to the arrangement and, for each change it is told about, makes
 * the adapter call and emits `statechange`.
 */

import type {
  ClipTrack,
  DecidedPanLaw,
  ClipId,
  MusicalTime,
  TrackId,
} from '@waveform-playlist/core';
import {
  DEFAULT_SAMPLE_RATE,
  DEFAULT_SAMPLES_PER_PIXEL,
  DEFAULT_ZOOM_LEVELS,
  constantTempo,
  isValidPpqn,
  selectedTrackAfterAbsence,
  shownValue,
  tempoOf,
} from '@waveform-playlist/core';
import { HeardPosition } from './heardPosition';
import { LoopRegion } from './loopRegion';
import {
  DEFAULT_BPM,
  firstTempoOf,
  handOverMusicalTime,
  hasTempo,
  isSame,
  keepAsked,
  keepsSeveralTempos,
  keepTempo,
  playsAt,
  noteFailedStart,
  noteStarted,
  ownTimeOf,
  releaseMusicalTime,
  setTempoPlayer,
  timeOf,
  type TempoPlayer,
} from './musicalTime';
import { outputLatencyOf, takeLatencyOf } from './latency';
import { AdapterSync } from './adapterSync';
import { ArrangementImpl } from './arrangement/Arrangement';
import type { ArrangementChange, ArrangementVersions } from './arrangement/Arrangement';
import type { AddTrackOptions, ClipBounds, MixerChangeOptions } from './arrangement';
import {
  attachDecodeContext,
  attachTimeBase,
  isArrangement,
  OTHER_VERSION_REFUSED,
} from './arrangement/attach';
import {
  assertFiniteNumber,
  assertNonNegative,
  assertPositiveFinite,
  assertValidTempo,
  assertValidVolume,
} from './arrangement/validate';
import { calculateDuration, findClosestZoomIndex } from './operations/timelineOperations';
import type {
  PlayoutAdapter,
  EngineState,
  EngineEvents,
  EditorEngineOptions,
  EngineDisposeOptions,
} from './types';

const DEFAULT_PPQN = 960;

/** The ppqn when it is one (core's rule: a whole number from 1 to 2^53 - 1), else `undefined`. */
function validPpqn(value: number | undefined): number | undefined {
  return isValidPpqn(value) ? value : undefined;
}

type EventName = keyof EngineEvents;

export class EditorEngine {
  private _arrangement: ArrangementImpl;
  private _stopFollowingArrangement: () => void;
  private _detachFromArrangement: (isUndone?: boolean) => void;
  private _detachDecodeContext: (() => void) | null = null;
  private _adapterSync: AdapterSync;
  private _currentTime = 0;
  private _playStartPosition = 0;
  /** Follows the running play, for `getAudibleTime()`. */
  private readonly _heard = new HeardPosition();
  private _isPlaying = false;
  /** Counts play() calls: an adapter's end belongs to the play it was counted in. */
  private _playCount = 0;
  private _selectedTrackId: TrackId | null = null;
  private _sampleRate: number;
  private _zoomLevels: number[];
  private _zoomIndex: number;
  private _selectionStart = 0;
  private _selectionEnd = 0;
  private _masterVolume = 1.0;
  private readonly _loop = new LoopRegion({
    ticksToSeconds: (tick) => this._ticksToSeconds(tick),
    secondsToTicks: (seconds) => this._secondsToTicksExact(seconds),
  });
  private _isLoopEnabled = false;
  /** Whether the adapter was last told to loop, a take left out (`_sendLoop`). */
  private _adapterLoops = false;
  /** The play that runs was given an end: it does not loop. */
  private _playHasEnd = false;
  /** Where the adapter was last told to play from: a take reads from it when the playback began. */
  private _playedFrom = 0;
  /** What the adapter was told of the takes (`PlayoutAdapter.setRecording`). */
  private _toldRecording = false;
  private _bpm: number;
  /** The one tempo the clips and the loop were last placed at; `null` when
   *  the adapter had several, or another one since. */
  private _placedAt: number | null = null;
  private _measured: { tracks: readonly ClipTrack[]; duration: number } | null = null;
  private readonly _tempoPlayer: TempoPlayer;
  /** What the adapter had when the clips and the loop were last placed. */
  private _followedTime: MusicalTime | undefined;
  /** The adapter is being told a tempo or a meter: what it says of it is not news. */
  private _tellsTime = false;
  private _ppqn: number;
  private _adapter: PlayoutAdapter | null;
  private _disposed = false;
  // eslint-disable-next-line @typescript-eslint/no-unsafe-function-type
  private _listeners: Map<string, Set<Function>> = new Map();

  readonly undoLimit: number;

  constructor(options: EditorEngineOptions = {}) {
    // undefined or null is not given: the default applies.
    if (options.sampleRate != null) {
      assertPositiveFinite(options.sampleRate, 'EditorEngine: sampleRate');
    }
    if (options.bpm != null) {
      assertValidTempo(options.bpm, 'EditorEngine: bpm');
    }
    this._sampleRate = options.sampleRate ?? DEFAULT_SAMPLE_RATE;
    this._zoomLevels = [...(options.zoomLevels ?? DEFAULT_ZOOM_LEVELS)];
    this._adapter = options.adapter ?? null;

    if (this._zoomLevels.length === 0) {
      throw new Error('EditorEngine: zoomLevels must not be empty');
    }

    const initialSpp = options.samplesPerPixel ?? DEFAULT_SAMPLES_PER_PIXEL;
    const zoomIndex = this._zoomLevels.indexOf(initialSpp);
    if (zoomIndex === -1) {
      throw new Error(
        `EditorEngine: samplesPerPixel ${initialSpp} is not in zoomLevels [${this._zoomLevels.join(', ')}]. ` +
          `Either pass a samplesPerPixel value that exists in zoomLevels, or include ${initialSpp} in your zoomLevels array.`
      );
    }
    this._zoomIndex = zoomIndex;
    // Adapter is the source of truth for PPQN when it supplies a whole number from 1 to 2^53 - 1;
    // otherwise fall back to options.ppqn (when valid) or 960 (#985). A value
    // that is not given (undefined or null) is passed over without a warning.
    const adapterPpqn = options.adapter?.ppqn;
    const optionPpqn = options.ppqn;
    const validAdapterPpqn = validPpqn(adapterPpqn);
    const validOptionPpqn = validPpqn(optionPpqn);
    this._ppqn = validAdapterPpqn ?? validOptionPpqn ?? DEFAULT_PPQN;
    if (adapterPpqn != null && validAdapterPpqn === undefined) {
      console.warn(
        `[waveform-playlist/engine] EditorEngine: adapter ppqn ${shownValue(adapterPpqn)} is not a whole number from 1 to 2^53 - 1; ignoring it, using ${this._ppqn}`
      );
    }
    if (optionPpqn != null && validOptionPpqn === undefined) {
      console.warn(
        `[waveform-playlist/engine] EditorEngine: ppqn ${shownValue(optionPpqn)} is not a whole number from 1 to 2^53 - 1; ignoring it, using ${this._ppqn}`
      );
    }

    const timeBase = {
      ppqn: this._ppqn,
      secondsToTicks: (seconds: number) => this._secondsToTicks(seconds),
      ticksToSeconds: (tick: number) => this._ticksToSeconds(tick),
      playback: {
        isPlaying: () => this._isPlaying,
        position: () => this.getCurrentTime(),
        latency: () =>
          this._isPlaying && this._adapter ? takeLatencyOf(this._adapter, this._playedFrom) : null,
      },
    };
    if (options.arrangement) {
      this._arrangement = asArrangementImpl(options.arrangement);
      if (options.undoLimit !== undefined) {
        console.warn(
          '[waveform-playlist] EditorEngine: undoLimit is ignored when an arrangement is ' +
            'passed. Set it on createArrangement({ undoLimit }).'
        );
      }
    } else {
      this._arrangement = new ArrangementImpl({ undoLimit: options.undoLimit });
    }
    this.undoLimit = this._arrangement.undoLimit;

    const ownTime = ownTimeOf(this._adapter, this._ppqn);
    try {
      // The tempo is there before the clips are: they are on its beats.
      this._bpm = handOverMusicalTime(this._arrangement, this._adapter, this._ppqn);
      this._tempoPlayer = {
        adapter: this._adapter,
        ppqn: this._ppqn,
        bpm: () => this._bpm,
        setMusicalTime: (time) => this._setMusicalTime(time),
      };

      // Attach first (clips without a tick get one, the others go to their
      // beats), then follow, then bring the adapter in step with the tracks that
      // are already there.
      this._detachFromArrangement = attachTimeBase(this._arrangement, timeBase);
      this._notePlace();
      try {
        if (options.bpm != null) this._startAtTempo(options.bpm);
      } catch (error) {
        // Nobody will hold this engine to dispose it. The arrangement is as it
        // was, with the tempos it was left at: what this adapter has by now is
        // not asked for.
        this._detachFromArrangement(true);
        throw error;
      }
      setTempoPlayer(this._arrangement, this._tempoPlayer);
      this._adapterSync = new AdapterSync(this._arrangement, this._adapter);
      this._stopFollowingArrangement = this._arrangement.onChange((change, at, removedTrackIds) =>
        this._onArrangementChange(change, at, removedTrackIds)
      );
      try {
        this._adapterSync.sendInitialTracks();
      } catch (error) {
        // Nobody will hold this engine to dispose it: let go of the arrangement here.
        this._stopFollowingArrangement();
        this._detachFromArrangement();
        releaseMusicalTime(this._arrangement, this._tempoPlayer);
        throw error;
      }
      noteStarted(this._arrangement, this._ppqn);
      this._followedTime = timeOf(this._adapter);
      this._arrangement.announceMusicalTime();
      this._adapter?.onMusicalTimeChange?.(() => this._followAdapterTime());
    } catch (error) {
      // The adapter can be used again: what it was given is not the app's.
      noteFailedStart(this._adapter, this._ppqn, ownTime);
      throw error;
    }
    // Bounded playback (#608): adapters that self-terminate at an endTime
    // report completion here. Deferred via queueMicrotask — the Tone adapter
    // fires this from inside the Transport tick chain, which catches nothing;
    // stopping the Transport re-entrantly from a tick callback is the hazard
    // the microtask sidesteps. Re-check _isPlaying inside: a consumer stop()
    // can land between the callback and the microtask.
    // The play that ended is named by its number: a play() that starts in
    // between (a restart) is not ended by the earlier play's end.
    this._adapter?.onPlaybackEnded?.(() => {
      const endedPlay = this._playCount;
      queueMicrotask(() => {
        if (this._isPlaying && !this._disposed && this._playCount === endedPlay) {
          this._stop({ atEnd: true });
        }
      });
    });
    // The arrangement's sources are decoded with the adapter's context, unless the host attaches one.
    const adapter = this._adapter;
    if (adapter && options.attachDecodeContext !== false) {
      this._detachDecodeContext = attachDecodeContext(
        this._arrangement,
        async () => adapter.audioContext
      );
    }
  }

  // ---------------------------------------------------------------------------
  // Undo/Redo
  // ---------------------------------------------------------------------------

  get canUndo(): boolean {
    return this._arrangement.canUndo;
  }

  get canRedo(): boolean {
    return this._arrangement.canRedo;
  }

  undo(): void {
    this._arrangement.undo();
  }

  redo(): void {
    this._arrangement.redo();
  }

  clearHistory(): void {
    this._arrangement.clearHistory();
  }

  beginTransaction(): void {
    this._arrangement.beginTransaction();
  }

  commitTransaction(): void {
    this._arrangement.commitTransaction();
  }

  abortTransaction(): void {
    this._arrangement.abortTransaction();
  }

  // ---------------------------------------------------------------------------
  // State snapshot
  // ---------------------------------------------------------------------------

  getState(): EngineState {
    const tracks = this._adapterSync.tracks();
    return {
      tracks,
      tracksVersion: this._arrangement.tracksVersion,
      mixerVersion: this._arrangement.mixerVersion,
      duration: this._durationOf(tracks),
      currentTime: this._currentTime,
      isPlaying: this._isPlaying,
      samplesPerPixel: this._zoomLevels[this._zoomIndex],
      sampleRate: this._sampleRate,
      selectedTrackId: this._selectedTrackId,
      zoomIndex: this._zoomIndex,
      canZoomIn: this._zoomIndex > 0,
      canZoomOut: this._zoomIndex < this._zoomLevels.length - 1,
      selectionStart: this._selectionStart,
      selectionEnd: this._selectionEnd,
      masterVolume: this._masterVolume,
      loopStart: this._loop.start,
      loopEnd: this._loop.end,
      isLoopEnabled: this._isLoopEnabled,
      bpm: this._bpm,
      ppqn: this._ppqn,
      canUndo: this.canUndo,
      canRedo: this.canRedo,
    };
  }

  // ---------------------------------------------------------------------------
  // Track Management
  // ---------------------------------------------------------------------------

  // A track holds audio clips or MIDI clips, never both (#756). The three
  // methods that take a track check it before they change anything, so a
  // throw leaves the engine, the undo history and the adapter untouched.
  setTracks(tracks: readonly ClipTrack[]): void {
    this._arrangement.setTracks(tracks);
  }

  addTrack(track: ClipTrack, options?: AddTrackOptions): void {
    this._arrangement.addTrack(track, options);
  }

  removeTrack(trackId: TrackId): void {
    this._arrangement.removeTrack(trackId);
  }

  /**
   * Move a track to a new position in the track order. Purely organizational —
   * track order is not audible (adapter nodes are keyed by track id), so the
   * adapter is deliberately NOT called: a setTracks() here would rebuild
   * playout and interrupt playback for a visual-only change. `toIndex` is
   * an integer (the arrangement throws a `TypeError` for anything else).
   */
  reorderTrack(trackId: TrackId, toIndex: number): void {
    this._arrangement.reorderTrack(trackId, toIndex);
  }

  /**
   * With a track: replace that track (an undo step). Without one: send the
   * current track to the adapter again (no full rebuild, no change of state).
   */
  updateTrack(trackId: TrackId, track?: ClipTrack): void {
    if (track) {
      this._arrangement.updateTrack(trackId, track);
      return;
    }
    // A disposed engine no longer follows the arrangement, and its adapter is
    // disposed or plays for the next engine.
    if (!this._disposed) this._adapterSync.sendTrack(trackId);
  }

  selectTrack(trackId: TrackId | null): void {
    if (trackId === this._selectedTrackId) return;
    this._selectedTrackId = trackId;
    this._emitStateChange();
  }

  // ---------------------------------------------------------------------------
  // Clip Queries
  // ---------------------------------------------------------------------------

  /** Get a clip's full bounds for trim constraint computation. Returns null if not found. */
  getClipBounds(clipId: ClipId): ClipBounds | null {
    return this._arrangement.getClipBounds(clipId);
  }

  /** Constrain a trim delta using the engine's collision/bounds logic.
   *  Uses the clip's current state and neighboring clips for constraints. */
  constrainTrimDelta(clipId: ClipId, boundary: 'left' | 'right', delta: number): number {
    return this._arrangement.constrainTrimDelta(clipId, boundary, delta);
  }

  // ---------------------------------------------------------------------------
  // Clip Editing (delegates to the arrangement)
  // ---------------------------------------------------------------------------

  /**
   * Move a clip by `delta` seconds. Returns the constrained delta actually applied (0 if no-op).
   * With `skipAdapter` the change is not sent to the adapter (a drag sends the track once, on drop).
   */
  moveClip(clipId: ClipId, delta: number, skipAdapter = false): number {
    const mark = this._adapterSync.markSkip(skipAdapter);
    try {
      return this._arrangement.moveClip(clipId, delta);
    } finally {
      this._adapterSync.unmarkIfUnchanged(mark);
    }
  }

  splitClip(clipId: ClipId, at: number): void {
    this._arrangement.splitClip(clipId, at);
  }

  trimClip(clipId: ClipId, boundary: 'left' | 'right', delta: number, skipAdapter = false): void {
    const mark = this._adapterSync.markSkip(skipAdapter);
    try {
      this._arrangement.trimClip(clipId, boundary, delta);
    } finally {
      this._adapterSync.unmarkIfUnchanged(mark);
    }
  }

  // ---------------------------------------------------------------------------
  // Playback (delegates to adapter, no-ops without adapter)
  // ---------------------------------------------------------------------------

  async init(): Promise<void> {
    if (this._adapter) {
      await this._adapter.init();
    }
  }

  play(startTime?: number, endTime?: number): void {
    if (this._disposed) return;
    const prevCurrentTime = this._currentTime;
    const prevPlayStartPosition = this._playStartPosition;
    // A play while playing starts again at its own position. The adapter is
    // stopped first (the native transport ignores play() while it plays);
    // that stop belongs to the restart and sends no 'stop' event.
    const restarting = this._isPlaying;
    this._playCount++;

    if (startTime !== undefined) {
      this._currentTime = Math.max(0, startTime);
    }

    // Remember where playback started (Audacity-style: stop returns here)
    this._playStartPosition = this._currentTime;

    if (this._adapter) {
      try {
        if (restarting) {
          // Read while the play it began with still runs.
          this._arrangement.readTakeSkip();
          this._adapter.stop();
        }
        this._tellRecording(this._adapter, this._arrangement.takes.length > 0);
        this._playAdapter(this._adapter, this._currentTime, endTime);
      } catch (err) {
        // Restore state so the engine isn't left with a moved playhead
        // but no audio. The throw propagates to the caller.
        this._currentTime = prevCurrentTime;
        this._playStartPosition = prevPlayStartPosition;
        // A refused restart has already stopped the earlier play: the engine
        // is stopped as after any stop, 'stop' event included.
        if (restarting) this.stop();
        throw err;
      }
    }

    this._isPlaying = true;
    // Before anyone is told: a latency the app gives from here is for the next take.
    this._arrangement.beginTakeSkip();
    this._emit('play');
    this._emitStateChange();
  }

  /**
   * Move the end of the play that runs, or take it away (`undefined`): the
   * play goes on, as one that `play(start, endTime)` gave this end. No event
   * is sent, and where `stop()` returns stays. An end at or before the
   * position ends the play. While nothing plays it does nothing.
   *
   * An adapter without `setPlayEnd` is stopped and played again from the
   * position that is heard (see `PlayoutAdapter.setPlayEnd`).
   */
  setPlayEnd(endTime?: number): void {
    // null: not given, for plain JavaScript.
    const end = endTime ?? undefined;
    if (end !== undefined) assertFiniteNumber(end, 'setPlayEnd: endTime', 'a finite number');
    const adapter = this._adapter;
    if (!this._isPlaying || !adapter) return;
    this._changePlay(() => {
      if (!adapter.setPlayEnd) {
        const position = this.getAudibleTime();
        if (end !== undefined && end <= position) {
          this._stop({ atEnd: true });
          return;
        }
        // An end the adapter has just reported was the old one's.
        this._playCount++;
        this._arrangement.readTakeSkip();
        adapter.stop();
        this._playAdapter(adapter, position, end);
        return;
      }
      // The loop is off while the play has an end, as in `play()`.
      if (end !== undefined) this._setAdapterLoop(adapter, this._currentTime, end);
      adapter.setPlayEnd(end);
      if (end === undefined) {
        this._playHasEnd = false;
        if (this._isLoopEnabled) this._sendLoop(adapter, this._mayLoop());
      }
    });
  }

  /** A change of the play that runs. When the adapter throws on it, the engine
   *  is stopped, 'stop' event included, and the error goes on to the caller. */
  private _changePlay(change: () => void): void {
    try {
      change();
    } catch (err) {
      this.stop();
      throw err;
    }
  }

  /** Starts the adapter. The loop is set BEFORE play(): the adapter caches it,
   *  then TonePlayout.play() applies it to the Transport before
   *  transport.start() and advances Clock._lastUpdate to skip stale ghost
   *  ticks. */
  private _playAdapter(adapter: PlayoutAdapter, position: number, endTime?: number): void {
    this._setAdapterLoop(adapter, position, endTime);
    this._heard.begin(position, this._contextTime(adapter));
    this._playedFrom = position;
    adapter.play(position, endTime);
  }

  /** The adapter's loop for a play from `position`: off for one with an end (a
   *  selection, an annotation), and for one at or past the loop's end, which
   *  plays on without looping (click-past-loop behaviour). */
  private _setAdapterLoop(adapter: PlayoutAdapter, position: number, endTime?: number): void {
    this._playHasEnd = endTime !== undefined;
    if (endTime !== undefined) {
      this._sendLoop(adapter, false);
    } else if (this._isLoopEnabled) {
      this._sendLoop(adapter, position < this._loop.end);
    }
  }

  /**
   * Gives the adapter the loop. A wrap it has just made was one of the loop
   * before. (Once nothing plays that record is not read, and a stop must not
   * fail on an adapter that cannot say its latency.)
   *
   * While a take runs a play does not loop: the take is one piece, and the
   * playhead stays with it (#1294). The setting is not touched, and the next
   * play without a take loops. A take begins at rest, so it never changes a
   * play that runs.
   */
  private _sendLoop(adapter: PlayoutAdapter, enabled: boolean): void {
    this._adapterLoops = enabled;
    const wraps = enabled && this._arrangement.takes.length === 0;
    const { start, end } = this._loop;
    if (this._isPlaying) this._observeHeard(adapter);
    this._heard.setLoop(wraps ? { start, end } : null);
    adapter.setLoop(wraps, start, end);
  }

  /** Records where the adapter is, before a change of its loop. */
  private _observeHeard(adapter: PlayoutAdapter): void {
    const now = this._contextTime(adapter);
    this._heard.observe(adapter.getCurrentTime(), now, this._audibleDelay(adapter));
  }

  /** The audio clock; NaN for an adapter in plain JavaScript that has no context. */
  private _contextTime(adapter: PlayoutAdapter): number {
    return adapter.audioContext?.currentTime ?? NaN;
  }

  /** How far the adapter's position is ahead of what is heard, in seconds. */
  private _audibleDelay(adapter: PlayoutAdapter): number {
    return outputLatencyOf(adapter) + this.lookAhead;
  }

  pause(): void {
    const played = this._isPlaying ? this._adapter : null;
    // Before nothing plays any more: a listener of the adapter's own pause
    // reads this position, and an adapter that throws on the pause leaves it.
    try {
      if (played) this._currentTime = played.getCurrentTime();
    } finally {
      // Also when it cannot say where it is: it would play on.
      this._endPlaying();
      this._adapter?.pause();
    }
    // Its clock may have moved on until it had stopped. Not when a listener of
    // its pause disposed this engine: the next one may use the adapter by now.
    if (played && this._adapter === played) this._currentTime = played.getCurrentTime();
    this._emit('pause');
    this._emitStateChange();
  }

  /**
   * Says whether a take runs, one that is still starting included: a transport
   * that counts in for takes only does it for the play that follows. Only when
   * it changes, so that a page which tells its adapter itself is not overruled
   * while no take runs.
   */
  private _tellRecording(adapter: PlayoutAdapter, isRecording: boolean): void {
    if (this._toldRecording === isRecording) return;
    adapter.setRecording?.(isRecording);
    this._toldRecording = isRecording;
  }

  /** A take is saved after its playback, whose latency it has to skip. */
  private _endPlaying(): void {
    this._arrangement.readTakeSkip();
    this._isPlaying = false;
  }

  stop(): void {
    this._stop();
  }

  private _stop(...how: Parameters<EngineEvents['stop']>): void {
    this._endPlaying();
    this._currentTime = this._playStartPosition;
    if (this._adapter) this._sendLoop(this._adapter, false);
    this._adapter?.stop();
    // The adapter rests where the engine does (stop() alone puts its clock at
    // 0). The engine does not read it there; a page's own readout of the
    // adapter's transport does.
    this._adapter?.seek(this._currentTime);
    this._emit('stop', ...how);
    this._emitStateChange();
  }

  /**
   * Move the position. While playing, the play goes on from there, with no
   * end (give it one with `setPlayEnd()`), and where `stop()` returns stays.
   * It is not a new play: the native transport does not count in, except when
   * the seek comes during a count-in, which begins again for the new position.
   */
  seek(time: number): void {
    this._currentTime = Math.max(0, time);
    const adapter = this._adapter;
    if (this._isPlaying && adapter) {
      this._changePlay(() => this._seekPlaying(adapter, this._currentTime));
    } else {
      // Stopped or paused, a seek moves where stop() returns to: the cursor
      // was put there, and the play that began elsewhere says nothing about it
      // any more (#726). While playing, the play's start stays.
      if (!this._isPlaying) this._playStartPosition = this._currentTime;
      adapter?.seek(this._currentTime);
    }
    this._emitStateChange();
  }

  private _seekPlaying(adapter: PlayoutAdapter, position: number): void {
    this._arrangement.readTakeSkip();
    this._setAdapterLoop(adapter, position);
    this._heard.begin(position, this._contextTime(adapter));
    this._playedFrom = position;
    adapter.seek(position);
    // The native transport stops when it is moved during a count-in. (An
    // adapter without `setPlayEnd` is played again by the call of that which
    // follows, in both editors.)
    if (adapter.setPlayEnd && !adapter.isPlaying()) this._playAdapter(adapter, position);
  }

  setMasterVolume(volume: number): void {
    assertValidVolume(volume, 'setMasterVolume');
    if (volume === this._masterVolume) return;
    this._masterVolume = volume;
    this._adapter?.setMasterVolume(volume);
    this._emitStateChange();
  }

  /**
   * Set the tempo. `bpm` must be a finite number above 0 (core's
   * `isValidTempo`): anything else throws before anything changes, a
   * `TypeError` for a value that is not a finite number and a `RangeError`
   * for one at or below 0. `atTick` is where the tempo starts (an adapter
   * with a tempo map): `undefined` or `null` was not given; a value that is
   * given must be a finite number of 0 or more, as a clip's `startTick`, or
   * the call throws before the adapter is told.
   * The bpm there is changes nothing, unless the adapter's tempos were changed
   * since the clips were placed (`transport.clearTempos()`): they move then.
   */
  setTempo(bpm: number, atTick?: number): void {
    // A bpm that cannot be played throws before anything changes, as the
    // tick below does, also on a disposed engine (#1027).
    assertValidTempo(bpm, 'setTempo: bpm');
    // A tick that was not given is undefined or null (#985); one that is given
    // passes the rule of a clip's `startTick`, before anything changes.
    const tick = atTick ?? undefined;
    if (tick !== undefined) assertNonNegative(tick, 'setTempo: atTick');
    if (this._disposed) return;
    if (tick === undefined && bpm === this._placedAt && this._isOnlyTempo(bpm)) {
      // Nothing moves. The app has asked for it all the same: it takes the
      // place of several tempos that are kept for the next adapter.
      keepTempo(this._arrangement, this._tempoPlayer, bpm);
      return;
    }
    const refusal = this._tempoRefusal(bpm, tick);
    if (refusal) throw refusal;
    this._applyTempo(bpm, tick);
  }

  /** Whether the adapter plays `bpm` and nothing else, as far as it says. */
  private _isOnlyTempo(bpm: number): boolean {
    return playsAt(this._adapter, this._ppqn, bpm) ?? true;
  }

  /** The clips are where the adapter plays them now. */
  private _notePlace(): void {
    this._placedAt = this._isOnlyTempo(this._bpm) ? this._bpm : null;
  }

  /** Something was put on a beat: at the tempo of the rest, or it does not count as placed. */
  private _notePlacing(): void {
    if (this._placedAt !== null && !this._isOnlyTempo(this._placedAt)) this._placedAt = null;
  }

  /**
   * Why a tempo is refused before anything changes, or `null`: it would move a
   * clip to the limit of clip times or past it (#1066), as an edit would be stopped.
   */
  private _tempoRefusal(bpm: number, tick?: number): RangeError | null {
    // Without the adapter's conversion the engine has one tempo and ignores
    // the tick (`_ticksToSeconds`), so that preview is exact. With it, the
    // adapter's preview; one that has none is previewed as a single tempo,
    // and a tempo at a tick is then not checked.
    const singleTempo = constantTempo(bpm, [4, 4], this._ppqn).ticksToSeconds;
    const preview = !this._adapter?.ticksToSeconds
      ? singleTempo
      : tick === undefined
        ? (this._adapter.previewTempo?.(bpm) ?? singleTempo)
        : this._adapter.previewTempo?.(bpm, tick);
    const overLimit = preview ? this._arrangement.startOverLimitWith(preview) : null;
    return overLimit === null
      ? null
      : new RangeError(`[waveform-playlist] setTempo(${bpm}): ${overLimit}`);
  }

  /** `isGiven`: by the constructor's `bpm`, which does not replace several kept tempos. */
  private _applyTempo(bpm: number, tick?: number, isGiven = false): void {
    // Commit only when the adapter accepts (an explicit `false` means refused,
    // e.g. the transport's multi-entry tempo-map guard — #407). Void-returning
    // and absent adapters count as accepted.
    const adapter = this._adapter;
    if (!this._tellTime(() => adapter?.setTempo?.(bpm, tick))) return;
    // Without the adapter's conversion there is one tempo, wherever it was set.
    if (!tick || !adapter?.ticksToSeconds) this._bpm = bpm;
    // The app may have changed the tempo at the start on the adapter itself.
    else this._bpm = firstTempoOf(adapter) ?? this._bpm;
    if (!isGiven || !keepsSeveralTempos(this._arrangement)) {
      keepTempo(this._arrangement, this._tempoPlayer, bpm, tick);
    }
    this._followTempo();
  }

  /** Tell the adapter a tempo or a meter; false when it refuses. */
  private _tellTime(tell: () => boolean | void): boolean {
    const adapter = this._adapter;
    if (adapter && this._isPlaying) this._observeHeard(adapter);
    this._tellsTime = true;
    try {
      if (tell() === false) return false;
    } finally {
      this._tellsTime = false;
    }
    this._noteHeardTempo();
    return true;
  }

  private _noteHeardTempo(): void {
    const adapter = this._adapter;
    if (adapter && this._isPlaying)
      this._heard.tempoChanged(adapter.getCurrentTime(), this._contextTime(adapter));
  }

  /** The tempo is another: the clips and the loop go to their beats, and everyone is told. */
  private _followTempo(): void {
    const adapter = this._adapter;
    this._followedTime = timeOf(adapter);
    this._notePlace();
    // The loop stays on its beats, as the clips do. The adapter is told where
    // that is now (the native transport moved its own), and goes on looping, or
    // not, as before.
    if (this._loop.followTempo() && adapter) this._sendLoop(adapter, this._adapterLoops);
    // The arrangement announces the recompute; the engine's listener sends
    // every track to the adapter and emits statechange.
    this._arrangement.recomputeStarts();
  }

  /** `arrangement.setMusicalTime()` while this engine plays it; `time` is a list that can be played. */
  private _setMusicalTime(time: MusicalTime): void {
    const adapter = this._adapter;
    const had = timeOf(adapter);
    if (!adapter || !had) {
      this._setOneTempo(time);
      return;
    }
    const isTempoKept = isSame(time.tempos, this._followedTime?.tempos);
    const overLimit = this._arrangement.startOverLimitWith(
      tempoOf(time, this._ppqn).ticksToSeconds
    );
    if (overLimit !== null && !isTempoKept) {
      throw new RangeError(`[waveform-playlist] setMusicalTime: ${overLimit}`);
    }
    if (!isSame(time, had)) {
      this._tellTime(() => {
        adapter.musicalTime = time;
      });
    }
    if (isTempoKept) {
      this._followedTime = timeOf(adapter);
      return;
    }
    this._bpm = firstTempoOf(adapter) ?? DEFAULT_BPM;
    this._followTempo();
  }

  /** For an adapter without `musicalTime`, or none: one tempo, and the meters are only kept. */
  private _setOneTempo(time: MusicalTime): void {
    const { tempos, meters } = time;
    if (tempos.length > 1) {
      throw new Error(
        '[waveform-playlist] setMusicalTime: this engine plays one tempo, got ' +
          `${tempos.length}. An adapter with musicalTime plays several (NativePlayoutAdapter)`
      );
    }
    const bpm = tempos[0]?.bpm ?? DEFAULT_BPM;
    const isTempoKept = bpm === this._placedAt && this._isOnlyTempo(bpm);
    const refusal = isTempoKept ? null : this._tempoRefusal(bpm);
    if (refusal) throw refusal;
    if (!isTempoKept && !this._tellTime(() => this._adapter?.setTempo?.(bpm))) {
      throw new Error(`[waveform-playlist] setMusicalTime: the adapter refused ${bpm} bpm`);
    }
    keepAsked(this._arrangement, time, this._ppqn);
    const meter = meters[0] ?? { numerator: 4, denominator: 4 };
    this._tellTime(() => this._adapter?.setMeter?.(meter.numerator, meter.denominator));
    if (isTempoKept) return;
    this._bpm = bpm;
    this._followTempo();
  }

  /** The app changed a tempo or a time signature on the adapter itself: it cannot be refused. */
  private _followAdapterTime(): void {
    if (this._tellsTime || this._disposed) return;
    // Another engine plays the arrangement by now.
    if (this._arrangement.tempoHold.player !== this._tempoPlayer) return;
    const time = timeOf(this._adapter);
    if (!time || isSame(time, this._followedTime)) return;
    if (isSame(time.tempos, this._followedTime?.tempos)) {
      this._followedTime = time;
      this._arrangement.announceMusicalTime();
      return;
    }
    this._noteHeardTempo();
    this._bpm = time.tempos[0]?.bpm ?? DEFAULT_BPM;
    this._followTempo();
  }

  /**
   * The position, in seconds: while playing the adapter's, which can be ahead
   * of what is heard (`getAudibleTime()`); while nothing plays the engine's
   * own, where the next `play()` begins. The adapter's says nothing then: its
   * transport can be shared (Tone.js has one for the page, which another
   * editor may play), or be where the engine before this one left it.
   */
  getCurrentTime(): number {
    if (this._adapter && this._isPlaying) {
      return this._adapter.getCurrentTime();
    }
    return this._currentTime;
  }

  /**
   * Audio scheduling lookahead in seconds — `getCurrentTime()` is this far ahead of
   * what the listener actually hears. Tone.js Transport reports a position that's
   * `lookAhead` ahead of audible (default 0.1s); native AudioContext-based adapters
   * have no lookahead and return 0. Visual consumers should use `getAudibleTime()`,
   * which applies this compensation only while playing.
   */
  get lookAhead(): number {
    return this._adapter?.lookAhead ?? 0;
  }

  /**
   * Output latency in seconds: how long after the audio context has played a
   * sound the listener hears it. The value the app gave the adapter, else what
   * the browser reports, else 0. Read it here, not from
   * `adapter.audioContext.outputLatency`, which is `undefined` on Tone.js's
   * default context. It can change while the engine plays (another device).
   */
  get outputLatency(): number {
    return outputLatencyOf(this._adapter);
  }

  /**
   * Playback position aligned with what the listener actually hears, for
   * visual consumers (playhead, progress overlays, auto-scroll).
   *
   * While playing: `getCurrentTime() − outputLatency − lookAhead`, held where
   * the audio was started (by `play()`, or by a seek while playing) during the
   * pre-roll window: it isn't audible until ~outputLatency + lookAhead after
   * that, so the cursor waits there instead of jumping backward. When the
   * adapter has gone back to the loop's start and the end of the pass is still
   * heard, it is there, at the end of the loop.
   *
   * While not playing: the raw resting position. A stationary cursor has no
   * audible counterpart — seek/stop/pause positions display exactly.
   *
   * Storage stays raw: never feed this value back into `play()`/`seek()`,
   * which compounds the subtraction on every cycle. Use `getCurrentTime()`
   * for storage and resume positions.
   */
  getAudibleTime(): number {
    if (!this._isPlaying) {
      return this._currentTime;
    }
    const adapter = this._adapter;
    if (!adapter) return Math.max(0, this._currentTime);
    // The clock first: read after the position, it could have moved on.
    const now = this._contextTime(adapter);
    const t = this._heard.at(adapter.getCurrentTime(), now, this._audibleDelay(adapter));
    return Number.isFinite(t) ? Math.max(0, t) : 0;
  }

  // ---------------------------------------------------------------------------
  // Selection & Loop
  // ---------------------------------------------------------------------------

  setSelection(start: number, end: number): void {
    const s = Math.min(start, end);
    const e = Math.max(start, end);
    if (s === this._selectionStart && e === this._selectionEnd) return;
    this._selectionStart = s;
    this._selectionEnd = e;
    this._emitStateChange();
  }

  /**
   * Set the loop, in seconds. It stays on its beats: a tempo change
   * (`setTempo`) moves `loopStart` and `loopEnd` with the clips.
   */
  setLoopRegion(start: number, end: number): void {
    const s = Math.min(start, end);
    const e = Math.max(start, end);
    if (s === this._loop.start && e === this._loop.end) return;
    this._loop.set(s, e);
    this._notePlacing();
    if (this._adapter) this._sendLoop(this._adapter, this._isLoopEnabled && this._mayLoop());
    this._emitStateChange();
  }

  setLoopEnabled(enabled: boolean): void {
    if (enabled === this._isLoopEnabled) return;
    this._isLoopEnabled = enabled;
    if (this._adapter) this._sendLoop(this._adapter, enabled && this._mayLoop());
    this._emitStateChange();
  }

  // ---------------------------------------------------------------------------
  // Per-Track Audio (persists into the arrangement, forwards to adapter, emits)
  // ---------------------------------------------------------------------------
  //
  // Each setter writes the value into the arrangement's mixer part (so a later
  // adapter rebuild via setTracks keeps the value, and mixerVersion is bumped);
  // the engine's listener then calls the adapter and emits statechange. Each
  // call is an undo step, unless `options` says otherwise: the same `gesture`
  // id joins one step, `undoable: false` is no step (`MixerChangeOptions`).
  //
  // When the arrangement changes nothing (a track it does not hold, or the
  // value the track already has), the adapter is still called from here,
  // with no statechange (a consumer may target a track that has not been
  // ingested yet). These are NOT structural
  // changes, so they deliberately do NOT bump tracksVersion — that would make
  // tracksVersion-gated consumers re-run expensive structural work (audio-graph
  // rewire, peak regeneration) on every volume/pan drag frame. Consumers that
  // cache a track snapshot (e.g. @dawcore/components' <daw-editor>) watch
  // mixerVersion to refresh that cache cheaply, so an unrelated setTracks
  // rebuild no longer reverts live mixer state (#501).

  setTrackVolume(trackId: TrackId, volume: number, options?: MixerChangeOptions): void {
    const changed = this._mixerChanged(() =>
      this._arrangement.setTrackVolume(trackId, volume, options)
    );
    if (!changed && !this._disposed) this._adapter?.setTrackVolume(trackId, volume);
  }

  setTrackMute(trackId: TrackId, muted: boolean, options?: MixerChangeOptions): void {
    const changed = this._mixerChanged(() =>
      this._arrangement.setTrackMute(trackId, muted, options)
    );
    // Through the adapter sync, so the track a take is recording onto stays
    // muted; a track it does not hold is sent the value given.
    if (!changed && !this._disposed) this._adapterSync.sendMixerValues(trackId, { muted });
  }

  setTrackSolo(trackId: TrackId, soloed: boolean, options?: MixerChangeOptions): void {
    const changed = this._mixerChanged(() =>
      this._arrangement.setTrackSolo(trackId, soloed, options)
    );
    if (!changed && !this._disposed) this._adapter?.setTrackSolo(trackId, soloed);
  }

  setTrackPan(trackId: TrackId, pan: number, options?: MixerChangeOptions): void {
    const changed = this._mixerChanged(() => this._arrangement.setTrackPan(trackId, pan, options));
    if (!changed && !this._disposed) this._adapter?.setTrackPan(trackId, pan);
  }

  /**
   * Set a track's pan law (#684): the arrangement's `setTrackPanLaw`.
   * Unlike the four setters above, nothing is sent to the adapter when the
   * arrangement changed nothing (a track it does not hold, the law the
   * track already has): for an adapter without `setTrackPanLaw` the call
   * would be a whole-track `updateTrack`.
   */
  setTrackPanLaw(trackId: TrackId, panLaw: DecidedPanLaw, options?: MixerChangeOptions): void {
    this._arrangement.setTrackPanLaw(trackId, panLaw, options);
  }

  /**
   * The tracks a take is recording onto, read from the arrangement (the
   * owner; no copy). The same set object until it changes; never write to
   * it: the arrangement's `addTake` is how a take enters. Such a track plays muted, so a UI can
   * disable its mute control while the id is in the set.
   */
  get recordingTrackIds(): ReadonlySet<TrackId> {
    return this._arrangement.recordingTrackIds;
  }

  // ---------------------------------------------------------------------------
  // Zoom
  // ---------------------------------------------------------------------------

  zoomIn(): void {
    if (this._zoomIndex > 0) {
      this._zoomIndex--;
      this._emitStateChange();
    }
  }

  zoomOut(): void {
    if (this._zoomIndex < this._zoomLevels.length - 1) {
      this._zoomIndex++;
      this._emitStateChange();
    }
  }

  setZoomLevel(samplesPerPixel: number): void {
    const newIndex = findClosestZoomIndex(samplesPerPixel, this._zoomLevels);
    if (newIndex === this._zoomIndex) return;
    this._zoomIndex = newIndex;
    this._emitStateChange();
  }

  // ---------------------------------------------------------------------------
  // Events
  // ---------------------------------------------------------------------------

  on<K extends EventName>(event: K, listener: EngineEvents[K]): void {
    if (!this._listeners.has(event)) {
      this._listeners.set(event, new Set());
    }
    this._listeners.get(event)!.add(listener);
  }

  off<K extends EventName>(event: K, listener: EngineEvents[K]): void {
    this._listeners.get(event)?.delete(listener);
  }

  // ---------------------------------------------------------------------------
  // Lifecycle
  // ---------------------------------------------------------------------------

  /**
   * A step that throws does not stop the teardown: every step is attempted,
   * and the first error is thrown once the engine has let go of everything
   * (#934; an adapter whose `onPlaybackEnded(null)` threw was left undisposed).
   * A failure of the adapter's own `dispose()` / `setTracks([])` is warned,
   * not thrown.
   */
  dispose(options: EngineDisposeOptions = {}): void {
    if (this._disposed) return;
    const steps: Array<() => void> = [
      // The adapter outlives this engine: stop what it plays first.
      () => {
        if (options.keepAdapter && this._isPlaying) this.stop();
        else this._arrangement.readTakeSkip();
      },
      () => {
        this._listeners.clear();
        // A listener of that stop has played again.
        if (options.keepAdapter && this._isPlaying) this.stop();
      },
      () => releaseMusicalTime(this._arrangement, this._tempoPlayer),
      () => {
        this._disposed = true;
        this._stopFollowingArrangement();
      },
      () => this._detachFromArrangement(),
      // Nobody tells the adapter when the take ends.
      () => {
        if (this._adapter) this._tellRecording(this._adapter, false);
      },
      () => this._detachDecodeContext?.(),
      () => {
        this._detachDecodeContext = null;
        this._isPlaying = false;
        this._adapter?.onPlaybackEnded?.(null);
        this._adapter?.onMusicalTimeChange?.(null);
      },
      () => this._releaseAdapter(options),
      // A kept adapter plays for the next engine: a page that still holds this
      // one must not start, stop or move it.
      () => {
        this._adapter = null;
      },
    ];
    const failures = steps.flatMap((step) => {
      try {
        step();
        return [];
      } catch (err) {
        return [err];
      }
    });
    if (failures.length > 0) throw failures[0];
  }

  private _releaseAdapter(options: EngineDisposeOptions): void {
    try {
      // A kept adapter is emptied: the next engine may have nothing to send
      // (an empty arrangement sends no setTracks), and this one's tracks must
      // not go on playing through it (#848).
      if (options.keepAdapter) this._adapter?.setTracks([]);
      else this._adapter?.dispose();
    } catch (err) {
      console.warn('[waveform-playlist/engine] Error disposing adapter:', err);
    }
  }

  // ---------------------------------------------------------------------------
  // Private helpers
  // ---------------------------------------------------------------------------

  /**
   * A `bpm` given to the constructor: as `setTempo(bpm)`, but one that is
   * refused does not stop the build. An adapter that throws on it does.
   */
  private _startAtTempo(bpm: number): void {
    if (bpm === this._bpm) {
      // The clips are at it. An adapter that does not say its tempo is told.
      if (!hasTempo(this._adapter, this._ppqn, bpm)) this._adapter?.setTempo?.(bpm);
      return;
    }
    const refusal = this._tempoRefusal(bpm);
    if (refusal === null) {
      this._applyTempo(bpm, undefined, true);
      return;
    }
    console.warn(
      `[waveform-playlist/engine] EditorEngine: bpm ${bpm} is not set, the tempo stays at ${this._bpm}:`,
      refusal
    );
  }

  /** The end of the last clip, in seconds; worked out once for each `tracks()` array. */
  private _durationOf(tracks: readonly ClipTrack[]): number {
    if (this._measured?.tracks !== tracks) {
      this._measured = { tracks, duration: calculateDuration(tracks) };
    }
    return this._measured.duration;
  }

  /** Runs a mixer setter on the arrangement. True when a value changed. */
  private _mixerChanged(change: () => void): boolean {
    const version = this._arrangement.mixerVersion;
    change();
    return this._arrangement.mixerVersion !== version;
  }

  /**
   * The arrangement changed: bring the adapter in step, then emit
   * `statechange`. Every change is one emission. An adapter that throws is
   * told with `adaptererror`, once for each change; it stops the `statechange`
   * and fails the arrangement call that is delivering (for a change made from
   * inside a listener, that is the outer call, which throws only its first
   * error). A `'load'` has no caller to fail, as audio arrived by itself, and
   * a `'recording'` change must not fail the capture that made it, so for these
   * the `statechange` is still emitted.
   */
  private _onArrangementChange(
    change: ArrangementChange,
    at: ArrangementVersions,
    removedTrackIds: readonly TrackId[]
  ): void {
    this._notePlacing();
    this._clearSelectionIfGone(removedTrackIds);
    try {
      this._applyToAdapter(change, at);
    } catch (error) {
      const hasCaller = change.type !== 'load' && change.type !== 'recording';
      if (!hasCaller && !this._listeners.get('adaptererror')?.size) {
        console.error(
          '[waveform-playlist] The playout adapter failed while ' +
            (change.type === 'load' ? 'loaded audio was applied:' : 'a take was followed:'),
          error
        );
      }
      this._emit('adaptererror', error);
      if (hasCaller) throw error;
    }
    this._emitStateChange();
  }

  /** The adapter calls of one change. After a throw the next track change sends every track. */
  private _applyToAdapter(change: ArrangementChange, at: ArrangementVersions): void {
    switch (change.type) {
      case 'mixer':
        this._adapterSync.sendMixerValues(change.trackId, change.values);
        break;
      case 'restoreMix': // an undo, a redo or an abort of the mix only: no track call
        this._adapterSync.sendMixerDiff(change.previousMixer);
        break;
      case 'recording': {
        // The stored mute, which the adapter sync sends as the mute the track
        // plays with. A recording id that is not a current track has nothing to send.
        const values = this._arrangement.getMixer().get(change.trackId);
        if (change.muteChanged && values) {
          this._adapterSync.sendMixerValues(change.trackId, { muted: values.muted });
        }
        if (this._adapter) this._tellRecording(this._adapter, this._arrangement.takes.length > 0);
        break;
      }
      case 'reorder': // not audible: adapter nodes are keyed by track id
      case 'history':
        break;
      default:
        this._adapterSync.follow(change, at);
        // A track call does not carry the mix to every adapter (Tone's
        // updateTrack replaces clips only): the setters for what differs.
        if (change.type === 'restore') this._adapterSync.sendMixerDiff(change.previousMixer);
    }
  }

  /**
   * Clear the selected track id when a change took its track away: a removal,
   * an undo, a redo or an abort, or a new id. Not when `setTracks` left the
   * track out, which lists nothing: a host may empty the tracks and add them
   * again. The id is then kept until a track of that id is back and goes.
   */
  private _clearSelectionIfGone(removedTrackIds: readonly TrackId[]): void {
    const selected = this._selectedTrackId;
    if (selected === null) return;
    this._selectedTrackId = selectedTrackAfterAbsence(
      selected,
      removedTrackIds.includes(selected),
      (id) => this._arrangement.getTracks().some((t) => t.id === id)
    );
  }

  private _emit(event: string, ...args: unknown[]): void {
    const listeners = this._listeners.get(event);
    if (listeners) {
      for (const listener of listeners) {
        try {
          listener(...args);
        } catch (error) {
          console.warn('[waveform-playlist/engine] Error in event listener:', error);
        }
      }
    }
  }

  /**
   * Whether the play that runs may loop: not one with an end (a selection, an
   * annotation), and not one past loopEnd, which plays on to the end of the
   * audio. While nothing plays, true: the next play decides for itself
   * (`_setAdapterLoop`), as `_isPlaying` is still false when it starts.
   */
  private _mayLoop(): boolean {
    if (!this._isPlaying) return true;
    if (this._playHasEnd) return false;
    // The adapter can be past the end while the last of the loop is heard, and
    // after a wrap it is in the loop while the end is still heard.
    return Math.min(this.getCurrentTime(), this.getAudibleTime()) < this._loop.end;
  }

  /** Without an adapter's conversions there is one tempo. */
  private _singleTempo() {
    return constantTempo(this._bpm, [4, 4], this._ppqn);
  }

  private _ticksToSeconds(tick: number): number {
    if (this._adapter?.ticksToSeconds) {
      return this._adapter.ticksToSeconds(tick);
    }
    return this._singleTempo().ticksToSeconds(tick);
  }

  private _secondsToTicks(seconds: number): number {
    if (this._adapter?.secondsToTicks) {
      return this._adapter.secondsToTicks(seconds);
    }
    return Math.round(this._singleTempo().secondsToTicks(seconds));
  }

  /** Not rounded, where the adapter can: the loop's place between two ticks is kept. */
  private _secondsToTicksExact(seconds: number): number {
    if (this._adapter?.secondsToTicksExact) return this._adapter.secondsToTicksExact(seconds);
    if (this._adapter?.secondsToTicks) return this._adapter.secondsToTicks(seconds);
    return this._singleTempo().secondsToTicks(seconds);
  }

  private _emitStateChange(): void {
    this._emit('statechange', this.getState());
  }
}

/** The object behind an `Arrangement` from `createArrangement()`. */
function asArrangementImpl(arrangement: unknown): ArrangementImpl {
  // By key, not `instanceof`: the arrangement may come from another copy of this package.
  if (isArrangement(arrangement)) return arrangement as ArrangementImpl;
  throw new Error(
    '[waveform-playlist] EditorEngine: the `arrangement` option must be an arrangement ' +
      `made by createArrangement(). ${OTHER_VERSION_REFUSED}`
  );
}
