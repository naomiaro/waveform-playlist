import type { SetTempoOptions, TrackId } from '@waveform-playlist/core';
import {
  TempoMap,
  isPositiveFinite,
  beatUnits,
  clipHandoverTime,
  tempoProblem,
  meterEntriesProblem,
  meterProblem,
  musicalTimeProblem,
  tickOfBeatUnits,
  trackPanLaw,
  type MusicalTime,
  type PanLaw,
  type PlayoutTrack,
  shownValue,
} from '@waveform-playlist/core';
import type {
  Tick,
  Sample,
  TransportOptions,
  MeterSignature,
  CountInMode,
  CountInEventData,
  TempoChangeEventData,
  MeterChangeEventData,
  SchedulerListenerError,
  ContextFrame,
} from './types';
import { Clock } from './core/clock';
import { startLead } from './core/start-lead';
import { Scheduler, ListenerErrorLog } from './core/scheduler';
import { assertValidLoopRange, assertLoopRangeSpansATick } from './core/loop-range';
import { Timer, DEFAULT_TIMER_INTERVAL_MS } from './core/timer';
import { SampleTimeline } from './timeline/sample-timeline';
import { MeterMap } from './timeline/meter-map';
import {
  quantizeTick as quantizeTickOnGrid,
  type GridSubdivision,
  type QuantizeOptions,
} from './timeline/quantize';
import { ClipPlayer, type ScheduledPass } from './audio/clip-player';
import { MetronomePlayer } from './audio/metronome-player';
import { CountInPlayer } from './audio/count-in-player';
import {
  DEFAULT_ACCENT_FREQUENCY,
  DEFAULT_NORMAL_FREQUENCY,
  clickFrequency,
  createDefaultClickSounds,
} from './audio/click-sounds';
import { MasterNode } from './audio/master-node';
import { TrackNode } from './audio/track-node';

export interface TransportEvents {
  play: () => void;
  pause: () => void;
  stop: () => void;
  loop: () => void;
  seek: (event: { seconds: number }) => void;
  tempochange: (event: TempoChangeEventData) => void;
  meterchange: (event: MeterChangeEventData) => void;
  countIn: (event: CountInEventData) => void;
  countInEnd: () => void;
  /** A bounded play(start, end) reached `end` and the transport stopped
   *  itself. Fires right AFTER the `stop` event, so a handler sees a stopped
   *  transport and may restart it (loop-on-end); never for a consumer
   *  stop()/pause()/seek(). (NativePlayoutAdapter forwards this to the
   *  engine's onPlaybackEnded hook.) */
  ended: () => void;
  /** One scheduler tick advanced the timeline: fires every
   *  `timerIntervalMs` (default 25 ms) while playing, AFTER the scheduler
   *  consumed the tick, with `seconds` = what `getCurrentTime()` returns
   *  (so a wrap reads as the position moving BACKWARDS, when it is heard — the transport emits no event for a wrap). Driven by the
   *  Worker timer, so it keeps its cadence in a hidden tab where
   *  requestAnimationFrame stops. Not emitted during a count-in (the position
   *  is held) nor on the tick that ends a bounded play (`stop`/`ended` fire
   *  instead). Meant for consumers that poll the playhead for state the
   *  transport does not announce (e.g. a tempo-map boundary crossed during
   *  playback); UI position updates should still use rAF. */
  tick: (event: { seconds: number }) => void;
  /** The AudioContext's clock was read lower than before while playing (a
   *  defensive path — the spec makes `currentTime` monotonic). The position
   *  was held: `seconds` is what getCurrentTime() reports (the
   *  count-in hold included) and `shiftSeconds` how far the context
   *  clock went back. Outside a count-in every scheduled source was re-created
   *  from the held position; during one the clicks already armed (which would
   *  fire late by the shift) are dropped and the count-in continues.
   *  Diagnostics only — nothing for a consumer to do. With no subscriber the
   *  first occurrence is warned to the console instead. */
  discontinuity: (event: { seconds: number; shiftSeconds: number }) => void;
  /** A scheduler listener threw while generating or consuming events. The
   *  scheduler skipped it and kept going; the host decides what to do. With
   *  no `error` listener registered the failure is reported via console.warn
   *  instead, so it is never silent. */
  error: (event: SchedulerListenerError) => void;
}

/** A loop wrap: the loop's bounds in seconds when it was made. */
interface LoopWrap {
  readonly start: number;
  readonly end: number;
}

type TransportEventType = keyof TransportEvents;

/** Where nothing was set. */
const DEFAULT_BPM = 120;
const DEFAULT_METER = Object.freeze({ numerator: 4, denominator: 4 });

const isSameList = (a: readonly unknown[], b: readonly unknown[]): boolean =>
  JSON.stringify(a) === JSON.stringify(b);

export class Transport {
  private _audioContext: AudioContext;
  private _clock: Clock;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private _scheduler: Scheduler<any>;
  private _timer: Timer;
  private _sampleTimeline: SampleTimeline;
  private _meterMap: MeterMap;
  private _tempoMap: TempoMap;
  private _clipPlayer!: ClipPlayer;
  private _metronomePlayer!: MetronomePlayer;
  private _masterNode!: MasterNode;
  private _trackNodes: Map<TrackId, TrackNode> = new Map();
  private _tracks: readonly PlayoutTrack[] = [];
  private _soloedTrackIds: Set<TrackId> = new Set();
  private _mutedTrackIds: Set<TrackId> = new Set();
  private _playing = false;
  /** Counts the play() calls that began, so that code which emits an event can
   *  tell whether a listener restarted the transport. */
  private _playRun = 0;
  private _disposed = false;
  /** `Clock.rebaseCount` as of the last resync; a higher count means sources
   *  armed in the old time base are still scheduled. */
  private _rebasesHandled = 0;
  private _warnedDiscontinuity = false;
  private _endTime: number | undefined;
  /** The loop wraps the scheduler has made that may not have been heard yet,
   *  oldest first. A wrap puts the clock behind the loop's start by the time
   *  left until it is heard; `_position()` reads the position through them. */
  private _wraps: readonly LoopWrap[] = [];
  /** Where playback begins after a count-in: it is scheduled a little before
   *  the bar ends, and the position is held there until that context time. */
  private _hold: { readonly at: number; readonly until: number } | null = null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private _listeners: Map<TransportEventType, Set<(...args: any[]) => void>> = new Map();

  // --- Count-In state ---
  private _countInEnabled = false;
  private _countInBars = 1;
  private _countInMode: CountInMode = 'recording-only';
  private _recording = false;
  private _countingIn = false;
  /** Playback is scheduled to begin on the bar that ends the count-in, and the
   *  bar has not come: for anyone who asks, the count-in still runs. */
  private _awaitingBar = false;
  private _countInStartPosition = 0;
  private _countInDuration = 0;
  private _countInPlayer!: CountInPlayer;
  /** The beats whose clicks play() itself scheduled, until the first tick tells
   *  the listeners: one that plays again would else do so inside of play(). */
  private _beatsBegun: CountInEventData[] | null = null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private _countInScheduler: Scheduler<any> | null = null;
  private _accentBuffer: AudioBuffer | null = null;
  private _normalBuffer: AudioBuffer | null = null;
  private _schedulerLookahead: number = 0.2;
  /** How long before the end of a count-in playback is scheduled: two timer
   *  ticks, so that one may be late, and never before the last click is
   *  scheduled. */
  private _countInMargin = 0;
  private readonly _errorLog = new ListenerErrorLog('[waveform-playlist] Transport: ');
  private _ppqn: number = 960;
  /** An engine plays this transport: the tempos and time signatures are its arrangement's. */
  private _isEnginePlaying = false;
  /** They were set here, by an option or a call, and not by an engine. */
  private _isOwnTime: boolean;

  constructor(audioContext: AudioContext, options: TransportOptions = {}) {
    this._audioContext = audioContext;
    // The Clock counts frames at the CONTEXT rate; options.sampleRate only
    // sets the SampleTimeline's rate and cannot stand in for it.
    if (!isPositiveFinite(audioContext.sampleRate)) {
      throw new Error(
        '[waveform-playlist] Transport: the AudioContext must report a positive finite sampleRate, got ' +
          shownValue(audioContext.sampleRate)
      );
    }

    const sampleRate = options.sampleRate ?? audioContext.sampleRate;
    const ppqn = options.ppqn ?? 960;
    const tempo = options.tempo ?? DEFAULT_BPM;
    const numerator = options.numerator ?? DEFAULT_METER.numerator;
    const denominator = options.denominator ?? DEFAULT_METER.denominator;
    const lookahead = options.schedulerLookahead ?? 0.2;
    const timerIntervalMs = options.timerIntervalMs ?? DEFAULT_TIMER_INTERVAL_MS;

    this._ppqn = ppqn;
    this._isOwnTime = [options.tempo, options.numerator, options.denominator].some(
      (given) => given != null
    );
    this._schedulerLookahead = lookahead;
    this._countInMargin = Math.min((2 * timerIntervalMs) / 1000, lookahead);

    Transport._validateOptions(
      sampleRate,
      ppqn,
      tempo,
      numerator,
      denominator,
      lookahead,
      timerIntervalMs
    );

    this._clock = new Clock(audioContext);
    this._sampleTimeline = new SampleTimeline(sampleRate);
    this._meterMap = new MeterMap(ppqn, numerator, denominator);
    this._tempoMap = new TempoMap(ppqn, tempo);

    this._scheduler = new Scheduler(this._tempoMap, {
      lookahead,
      onLoop: (loopStartSeconds, loopEndSeconds, currentTimeSeconds, shiftSeconds) => {
        // The wrap fires in the middle of advance(), which runs ahead of real
        // time by the lookahead. Post-wrap events use toAudioTime(), so the
        // clock is moved to where loopStart falls on the audio time of the
        // boundary, not on "now". A shift, not a seek: the context's clock may
        // have moved on since the tick read it, and the pass would start late.
        this._clock.shift(shiftSeconds);
        const unheard = this._unheardWraps(currentTimeSeconds);
        this._wraps = [...unheard, { start: loopStartSeconds, end: loopEndSeconds }];
      },
      onError: (error) => this._emitError(error),
    });
    this._sampleTimeline.setTempoMap(this._tempoMap);

    this._initAudioGraph(audioContext);
    this._initCountIn(audioContext, options);

    this._timer = new Timer(
      () => {
        try {
          this._tick();
        } catch (err) {
          this._onTickFailure(err);
        }
      },
      { intervalMs: timerIntervalMs }
    );
  }

  /** One scheduling tick. Anything thrown here is a transport-internal
   *  fault (not a listener failure — those are caught by the scheduler); the
   *  wrapper above stops the transport rather than retrying it 40×/s. */
  private _tick(): void {
    {
      let time = this._clock.getTime();
      if (this._clock.rebaseCount !== this._rebasesHandled) {
        this._rebasesHandled = this._clock.rebaseCount;
        this._resyncAfterDiscontinuity();
        // A discontinuity listener may have stopped the transport or moved it.
        if (!this._playing) return;
        time = this._clock.getTime();
      }
      if (this._countingIn) {
        const countIn = this._countInScheduler;
        const begun = this._beatsBegun;
        this._beatsBegun = null;
        for (const beat of begun ?? []) {
          this._emit('countIn', beat);
          // A countIn listener may have cancelled this count-in, or begun another.
          if (this._countInScheduler !== countIn) return;
        }
        countIn?.advance(time);
        if (this._countInScheduler !== countIn) return;
        // Playback is scheduled when the last ticks before the end of the bar
        // come, so that it begins on the bar and not at the tick after it. The
        // last click is scheduled by then and rings out.
        const remaining = this._countInDuration - time;
        if (remaining <= this._countInMargin) this._finishCountIn(remaining >= 0);
        return;
      }
      if (this._awaitingBar) {
        if (this._isHeld()) {
          this._scheduler.advance(time);
          return;
        }
        this._announcePlayback();
        // A listener may have stopped the transport, or moved it.
        if (!this._isRolling()) return;
        time = this._clock.getTime();
      }
      if (this._endTime !== undefined && time >= this._endTime) {
        this._endPlay();
        return;
      }
      this._scheduler.advance(time);
      // getCurrentTime(), not the raw clock: a loop wrap moves the clock up to
      // the lookahead before the wrap is heard.
      this._emit('tick', { seconds: this.getCurrentTime() });
    }
  }

  /** The clock absorbed a backward context re-base since the last resync:
   *  sources armed through the old anchor's toAudioTime() hold ABSOLUTE
   *  context times and would now fire late by the shift. Outside a count-in,
   *  re-create them from the position getCurrentTime() reports (the
   *  seek-while-playing path minus the move). During a count-in the clicks already armed are
   *  dropped rather than regenerated (CountInPlayer counts beats, so a
   *  regenerate would double-fire); the count-in→play transition is
   *  clock-driven and still lands on the held clock. */
  private _resyncAfterDiscontinuity(): void {
    const shiftSeconds = this._clock.frameToSeconds(this._clock.lastRebaseFrames as ContextFrame);
    let seconds: number;
    if (this._countingIn) {
      this._countInPlayer.silence();
      seconds = this._countInStartPosition;
    } else {
      if (this._hold) this._hold = { ...this._hold, until: this._hold.until - shiftSeconds };
      seconds = this._rescheduleFromHere();
    }
    const listeners = this._listeners.get('discontinuity');
    if (listeners && listeners.size > 0) {
      this._emit('discontinuity', { seconds, shiftSeconds });
    } else if (!this._warnedDiscontinuity) {
      // Keep the one path that produces an audible artifact visible.
      this._warnedDiscontinuity = true;
      console.warn(
        '[waveform-playlist] Transport: discontinuity — the AudioContext clock went backwards by ' +
          shiftSeconds +
          ' s while playing (re-base #' +
          this._clock.rebaseCount +
          '); position held at ' +
          seconds +
          ' s and scheduled audio re-created. Subscribe to the "discontinuity" event for further occurrences.'
      );
    }
  }

  /** Sources are (re)created from the current anchor here: any re-base
   *  absorbed before this point concerns audio that no longer exists. */
  private _markRebasesHandled(): void {
    this._rebasesHandled = this._clock.rebaseCount;
  }

  /** A tick threw: warn once and stop, so the engine sees a `stop` and no
   *  one is left looking at a "playing" transport that renders silence. */
  private _onTickFailure(err: unknown): void {
    console.warn(
      '[waveform-playlist] Transport: stopping — the scheduling tick threw: ' +
        (err instanceof Error
          ? err.name + ': ' + err.message + (err.stack ? '\n' + err.stack : '')
          : String(err))
    );
    try {
      this.stop();
    } catch (stopErr) {
      console.warn(
        '[waveform-playlist] Transport: stop() after a tick failure also threw: ' + String(stopErr)
      );
      this._timer.stop();
      this._playing = false;
    }
  }

  get audioContext(): AudioContext {
    return this._audioContext;
  }

  get ppqn(): number {
    return this._ppqn;
  }

  /** The current tempo map. Immutable: every tempo edit swaps in a new map,
   *  so a reference you hold keeps converting with the tempo it had. */
  get tempoMap(): TempoMap {
    return this._tempoMap;
  }

  // --- Playback ---

  play(startTime?: number, endTime?: number): void {
    if (this._refuseIfDisposed('play')) return;
    if (startTime !== undefined) assertFiniteSeconds('play', 'startTime', startTime);
    if (endTime !== undefined) assertFiniteSeconds('play', 'endTime', endTime);
    if (this._playing) return;
    this._playRun++;

    if (startTime !== undefined) {
      this._clock.seekTo(startTime);
      this._forgetScheduled();
    }

    // Check if count-in should activate
    if (this._shouldCountIn()) {
      this._startCountIn(endTime);
      return;
    }

    this._setEndTime(endTime);

    this._markRebasesHandled();
    this._clock.start(startLead(this._audioContext));

    // Everything is scheduled anew: a pause silenced all that was.
    this._scheduleFromPosition();

    this._timer.start();
    this._playing = true;
    this._emit('play');
  }

  pause(): void {
    if (!this._playing) return;

    if (this.isCountingIn()) {
      const position = this.getCurrentTime();
      this._cancelCountIn();
      this._clock.stop();
      // The clock timed the count-in: put it back where play() was to start.
      this._clock.seekTo(position);
      this._forgetScheduled();
      this._silenceAll();
      this._playing = false;
      this._emit('pause');
      return;
    }

    this._timer.stop();
    this._clock.stop();
    const position = this._position();
    if (position !== this._clock.getTime()) this._clock.seekTo(position);
    this._forgetScheduled();
    this._silenceAll();
    this._playing = false;
    this._emit('pause');
  }

  stop(): void {
    const wasPlaying = this._playing;
    if (this.isCountingIn()) {
      this._cancelCountIn();
    }
    this._timer.stop();
    this._clock.reset();
    this._forgetScheduled();
    this._scheduler.reset(0);
    this._silenceAll();
    this._playing = false;
    this._setEndTime(undefined);
    if (wasPlaying) {
      this._emit('stop');
    }
  }

  /**
   * Moves the end of the play that runs, or takes it away (`undefined`):
   * `play(start, endTime)` with another `endTime`. Nothing starts again: what
   * sounds goes on, a count-in in progress too, and there is no new count-in.
   * What is scheduled past a nearer end does not sound; what a later end
   * reaches is scheduled. `ended` fires once, at the end as it is then. An end
   * at or before the position ends the play at once. While a loop is on, an end
   * inside it ends the play in this pass; one past the loop's end is not
   * reached. While nothing plays it
   * does nothing: the next `play()` has an end of its own.
   */
  setPlayEnd(endTime?: number): void {
    if (this._refuseIfDisposed('setPlayEnd')) return;
    // null: not given, for plain JavaScript.
    const end = endTime ?? undefined;
    if (end !== undefined) assertFiniteSeconds('setPlayEnd', 'endTime', end);
    if (!this._playing || end === this._endTime) return;
    const position = this.getCurrentTime();
    // The old end may have passed since the last timer tick: what played has
    // stopped there, and nothing starts it again.
    const hasEnded = this._endTime !== undefined && this._endTime <= position;
    if (hasEnded || (end !== undefined && end <= position)) {
      this._endPlay();
      return;
    }
    const isRolling = this._isRolling();
    // An end in the pass that is heard: the loop does not go back. In ticks: the
    // loop's end, in seconds, is that of its tick and not the one it was given.
    const endTick = end !== undefined ? this.timeToTick(end) : Infinity;
    if (isRolling && this._wraps.some((wrap) => endTick <= this.timeToTick(wrap.end))) {
      this._undoWraps();
    }
    this._setEndTime(end);
    if (!isRolling) return;
    if (end !== undefined) this._dropFrom(this.timeToTick(end));
    // The old end may be nearer than the next timer tick.
    this._scheduler.advance(this._clock.getTime());
  }

  /** Drops what is scheduled from `tick` on, which playback has not reached. */
  private _dropFrom(tick: Tick): void {
    this._scheduler.rewindTo(tick);
    this._clipPlayer.dropFrom(tick);
    this._metronomePlayer.dropFrom(tick);
  }

  /** A bounded play has come to its end. */
  private _endPlay(): void {
    this.stop();
    this._emit('ended');
  }

  seek(time: number): void {
    if (this._refuseIfDisposed('seek')) return;
    // Before any mutation: a NaN that threw mid-seek left the transport
    // "playing" with no timer and every source silenced.
    assertFiniteSeconds('seek', 'time', time);
    const wasPlaying = this._playing;
    const wasCountingIn = this.isCountingIn();

    if (wasCountingIn) {
      this._cancelCountIn();
      this._clock.stop();
      this._playing = false;
    }

    if (wasPlaying && !wasCountingIn) {
      this._timer.stop();
      this._clock.stop();
    }

    this._silenceAll();
    this._clock.seekTo(time);
    this._forgetScheduled();
    this._markRebasesHandled(); // seek re-creates everything below
    // Clear stale endTime — seeking past a previous endTime shouldn't
    // cause immediate stop on the next play()
    this._setEndTime(undefined);

    // Resume playback only if was playing normally (not counting in)
    if (wasPlaying && !wasCountingIn) {
      this._clock.start(startLead(this._audioContext));
      this._scheduleFromPosition();
      this._timer.start();
    }
    this._emit('seek', { seconds: time });
  }

  getCurrentTime(): number {
    if (this._countingIn) {
      return this._countInStartPosition;
    }
    return this._position();
  }

  /** The position that is heard now. A wrap is made up to the lookahead before
   *  it is heard, and moves the clock behind the loop's start; until then the
   *  position is still in the pass before, at the end of the loop. */
  private _position(): number {
    if (this._hold && this._isHeld()) return this._hold.at;
    return this._unwrapped();
  }

  /** Whether the bar that playback begins on has not come. A time that is a
   *  rounding short of it is the bar. */
  private _isHeld(): boolean {
    const halfFrame = 0.5 / this._audioContext.sampleRate;
    return !!this._hold && this._audioContext.currentTime < this._hold.until - halfFrame;
  }

  /** The clock's position with the wraps that have not been heard undone. */
  private _unwrapped(): number {
    const time = this._clock.getTime();
    return time + this._unheardSeconds(time);
  }

  /** How long the wraps are, together, that are not heard at a clock time. */
  private _unheardSeconds(time: number): number {
    return this._unheardWraps(time).reduce((sum, wrap) => sum + wrap.end - wrap.start, 0);
  }

  /** The wraps that are not heard at a clock time, the last ones made. */
  private _unheardWraps(time: number): readonly LoopWrap[] {
    let seconds = time;
    let first = this._wraps.length;
    // At the wrap itself the clock can be a rounding short of the loop's start.
    const halfFrame = 0.5 / this._audioContext.sampleRate;
    while (first > 0 && seconds < this._wraps[first - 1].start - halfFrame) {
      first--;
      seconds += this._wraps[first].end - this._wraps[first].start;
    }
    return this._wraps.slice(first);
  }

  private _isWrapUnheard(): boolean {
    return this._unheardSeconds(this._clock.getTime()) > 0;
  }

  /** The clock was moved to a new position. */
  private _forgetScheduled(): void {
    this._wraps = [];
    this._hold = null;
  }

  /** Schedules from the position, what is due now included: a clip that starts
   *  right there would otherwise wait for the first timer tick. */
  private _scheduleFromPosition(): number {
    const seconds = this._position();
    this._scheduler.reset(seconds);
    // generate() finds the clips that start from here on; the ones that began
    // before are started mid-clip.
    this._clipPlayer.onPositionJump(this.timeToTick(seconds));
    this._scheduler.advance(this._clock.getTime());
    return seconds;
  }

  /** Takes back the wraps that are scheduled and not heard: the pass that is
   *  heard plays on, and what comes after it is dropped. Returns the context time
   *  of the first one, `Infinity` when there is none. */
  private _undoWraps(): number {
    const time = this._clock.getTime();
    const [first] = this._unheardWraps(time);
    if (!first) return Infinity;
    const shift = this._unheardSeconds(time);
    const when = this._clock.toAudioTime(first.end - shift);
    // First: the players read the time of a play's end from the clock.
    this._clock.shift(shift);
    this._wraps = [];
    this._clipPlayer.undoJump(when);
    this._metronomePlayer.undoJump(when);
    this._scheduler.resumeAt(this.timeToTick(first.end));
    return when;
  }

  /** Drops everything scheduled, the wraps that have not been heard included,
   *  and schedules again from the position, moved by `shiftSeconds`. Returns the
   *  position it schedules from. */
  private _rescheduleFromHere(shiftSeconds = 0): number {
    this._silenceAll();
    this._clock.shift(this._unheardSeconds(this._clock.getTime()) + shiftSeconds);
    this._wraps = [];
    return this._scheduleFromPosition();
  }

  /** Where a bounded play ends; undefined for one that goes on. */
  private _setEndTime(endTime: number | undefined): void {
    this._endTime = endTime;
    this._scheduler.setPlayEnd(endTime !== undefined ? this.timeToTick(endTime) : null);
    this._clipPlayer.setPlayEnd(endTime ?? null);
  }

  /** Whether the timeline is scheduled: playing, and past the count-in or
   *  waiting for the bar that ends it. */
  private _isRolling(): boolean {
    return this._playing && !this._countingIn;
  }

  /** What is scheduled and not over: the pass that is heard, and one after each
   *  wrap that is not heard yet. */
  private _scheduledPasses(): ScheduledPass[] {
    const passes: ScheduledPass[] = [];
    const wraps = this._unheardWraps(this._clock.getTime());
    let from = this._position();
    let shift = wraps.reduce((sum, wrap) => sum + wrap.end - wrap.start, 0);
    for (const { start, end } of wraps) {
      const until = this._clock.toAudioTime(end - shift);
      passes.push({ from, toTick: this.timeToTick(end), shift, until });
      from = start;
      shift -= end - start;
    }
    return [...passes, { from, toTick: this._scheduler.scheduledTo, shift: 0 }];
  }

  /** Current position in whole AudioContext frames (the clock's native unit
   *  for elapsed time). Same count-in hold as
   *  getCurrentTime(). CONTEXT-rate frames — `getCurrentSample()` is the
   *  timeline-rate view. */
  getCurrentFrame(): ContextFrame {
    if (this._countingIn) {
      return this._clock.secondsToFrame(this._countInStartPosition);
    }
    const position = this._position();
    return position === this._clock.getTime()
      ? this._clock.getFrame()
      : this._clock.secondsToFrame(position);
  }

  /** Current position in SampleTimeline samples (the `sampleRate` option's
   *  rate; equal to getCurrentFrame() only when that matches the context).
   *  Rounded once, at the Sample boundary. */
  getCurrentSample(): Sample {
    return this._sampleTimeline.secondsToSamples(this.getCurrentTime());
  }

  /** How many backward AudioContext clock readings the transport has absorbed
   *  (see the `discontinuity` event). Diagnostics. */
  get rebaseCount(): number {
    return this._clock.rebaseCount;
  }

  isPlaying(): boolean {
    return this._playing;
  }

  // --- Tracks ---

  /**
   * Replaces every track, and the nodes of each. While they play, what sounds
   * is heard until the new tracks take over, all at one time a little ahead,
   * and the old nodes go then. What sounds of a track that has or had an effects
   * chain of its own is silent at once, as in `removeTrack()`.
   */
  setTracks(tracks: readonly PlayoutTrack[]): void {
    // First: a volume or pan the browser refuses throws here, and what plays goes
    // on. None is connected before all are built, so nothing of them is left.
    const trackNodes = new Map<TrackId, TrackNode>();
    for (const track of tracks) {
      const trackNode = new TrackNode(track.id, this._audioContext, trackPanLaw(track));
      trackNode.setVolume(track.volume);
      trackNode.setPan(track.pan);
      trackNodes.set(track.id, trackNode);
    }
    trackNodes.forEach((trackNode) => trackNode.connectOutput(this._masterNode.input));

    const isRolling = this._isRolling();
    // A timer held up for longer than the lookahead leaves the cursor behind
    // the position: the next tick would start again what is started here.
    if (isRolling) this._scheduler.advance(this._clock.getTime());
    const replaced = [...this._trackNodes.values()];
    for (const node of replaced) {
      if (node.hadEffects) this._clipPlayer.silenceTrack(node.id);
    }
    this._trackNodes = trackNodes;
    this._tracks = tracks;
    this._mutedTrackIds = new Set(tracks.filter((t) => t.muted).map((t) => t.id));
    this._soloedTrackIds = new Set(tracks.filter((t) => t.soloed).map((t) => t.id));

    this._applyMuteState();
    if (isRolling) {
      this._clipPlayer.replaceTracks(tracks, this._trackNodes, this._scheduledPasses());
    } else {
      this._clipPlayer.setTracks(tracks, this._trackNodes);
    }
    for (const node of replaced) this._clipPlayer.whenSilent(node, () => node.dispose());
  }

  addTrack(track: PlayoutTrack): void {
    const trackNode = new TrackNode(track.id, this._audioContext, trackPanLaw(track));
    trackNode.setVolume(track.volume);
    trackNode.setPan(track.pan);
    trackNode.connectOutput(this._masterNode.input);
    this._trackNodes.set(track.id, trackNode);

    if (track.muted) {
      this._mutedTrackIds.add(track.id);
    }
    if (track.soloed) {
      this._soloedTrackIds.add(track.id);
    }

    this._tracks = [...this._tracks, track];
    this._applyMuteState();
    // Before the clip player has the track: its clips join below, not here.
    if (this._isRolling()) this._scheduler.advance(this._clock.getTime());
    this._clipPlayer.setTracks(this._tracks, this._trackNodes);
    if (this._isRolling()) {
      this._clipPlayer.replaceTrack(track.id, track, this._scheduledPasses());
    }
  }

  /**
   * Removes a track. For what sounds of it that is the same edit as an update
   * that takes all its clips: it is heard until the others take over, 20 to
   * 35 ms, and the track's nodes go then. One that has or had an effects chain of
   * its own is silent at once: the chain can be taken apart before or after this
   * call, and the rest would be heard without it.
   */
  removeTrack(trackId: TrackId): void {
    const node = this._trackNodes.get(trackId);
    const track = this._tracks.find((t) => t.id === trackId);
    if (node?.hadEffects) {
      this._clipPlayer.silenceTrack(trackId);
    } else if (track && this._isRolling()) {
      this._scheduler.advance(this._clock.getTime());
      this._clipPlayer.replaceTrack(trackId, { ...track, clips: [] }, []);
    }
    this._trackNodes.delete(trackId);
    this._soloedTrackIds.delete(trackId);
    this._mutedTrackIds.delete(trackId);
    this._tracks = this._tracks.filter((t) => t.id !== trackId);
    this._applyMuteState();
    this._clipPlayer.setTracks(this._tracks, this._trackNodes);
    if (node) this._clipPlayer.whenSilent(node, () => node.dispose());
  }

  updateTrack(trackId: TrackId, track: PlayoutTrack): void {
    this._tracks = this._tracks.map((t) => (t.id === trackId ? track : t));

    const node = this._trackNodes.get(trackId);
    if (node) {
      node.setVolume(track.volume);
      node.setPan(track.pan);
      // The track's own law (#684). A track that carries none ('auto', or
      // one given without an arrangement) takes it from its clips.
      node.setPanLaw(trackPanLaw(track));
    }

    // Update mute/solo
    if (track.muted) {
      this._mutedTrackIds.add(trackId);
    } else {
      this._mutedTrackIds.delete(trackId);
    }
    if (track.soloed) {
      this._soloedTrackIds.add(trackId);
    } else {
      this._soloedTrackIds.delete(trackId);
    }

    this._applyMuteState();
    if (!this._isRolling()) {
      this._clipPlayer.updateTrack(trackId, track);
      return;
    }
    // As in `setTracks`: the cursor may be behind the position.
    this._scheduler.advance(this._clock.getTime());
    this._clipPlayer.replaceTrack(trackId, track, this._scheduledPasses());
  }

  // --- Track Controls ---

  setTrackVolume(trackId: TrackId, volume: number): void {
    const node = this._trackNodes.get(trackId);
    if (!node) {
      console.warn('[waveform-playlist] setTrackVolume: unknown trackId "' + trackId + '"');
      return;
    }
    node.setVolume(volume);
  }

  setTrackPan(trackId: TrackId, pan: number): void {
    const node = this._trackNodes.get(trackId);
    if (!node) {
      console.warn('[waveform-playlist] setTrackPan: unknown trackId "' + trackId + '"');
      return;
    }
    node.setPan(pan);
  }

  /**
   * Set a track's pan law (#684): `'mono'`, `'stereo'`, or `'auto'` for
   * "from the clips of the track the transport holds". The clips are not
   * touched: playing sources go on playing, and the pan stage ramps to the
   * new law. A later `updateTrack` or `setTracks` takes the law from the
   * track it is given (its `panLaw`, else its clips).
   */
  setTrackPanLaw(trackId: TrackId, panLaw: PanLaw): void {
    const node = this._trackNodes.get(trackId);
    const track = this._tracks.find((t) => t.id === trackId);
    if (!node || !track) {
      console.warn('[waveform-playlist] setTrackPanLaw: unknown trackId "' + trackId + '"');
      return;
    }
    node.setPanLaw(trackPanLaw({ ...track, panLaw }));
  }

  setTrackMute(trackId: TrackId, muted: boolean): void {
    if (muted) {
      this._mutedTrackIds.add(trackId);
    } else {
      this._mutedTrackIds.delete(trackId);
    }
    this._applyMuteState();
  }

  setTrackSolo(trackId: TrackId, soloed: boolean): void {
    if (soloed) {
      this._soloedTrackIds.add(trackId);
    } else {
      this._soloedTrackIds.delete(trackId);
    }
    this._applyMuteState();
  }

  // --- Master ---

  setMasterVolume(volume: number): void {
    this._masterNode.setVolume(volume);
  }

  // --- Loop ---

  /** Primary loop API — ticks as source of truth. Throws when `enabled` and
   *  the range is non-finite, empty or inverted; nothing is changed and no
   *  `loop` event fires. (NativePlayoutAdapter translates the engine's
   *  default empty region to a disabled loop before reaching here.) */
  setLoop(enabled: boolean, startTick: Tick, endTick: Tick): void {
    // Validate here so the error names this method, not the scheduler's.
    assertValidLoopRange('Transport.setLoop', enabled, startTick, endTick, 'tick');
    const before = this._scheduler.loop;
    this._scheduler.setLoop(enabled, startTick, endTick);
    const loop = this._scheduler.loop;
    if (loop?.start !== before?.start || loop?.end !== before?.end) this._followLoopChange();
    this._emit('loop');
  }

  /** What is scheduled no longer fits a changed loop when the next pass has
   *  been scheduled already, or events after the loop's new end have. What is
   *  heard plays on; only what comes after it is scheduled anew. */
  private _followLoopChange(): void {
    if (!this._isRolling()) return;
    const undoneAt = this._undoWraps();
    const newEnd = this._isLoopEndPassedUnheard() ? this._scheduler.loop : null;
    // With all scheduled up to the end and nothing after it, none is stopped there.
    const isCut = newEnd !== null && this._scheduler.scheduledTo > newEnd.end;
    const endsAt = isCut ? this._clock.toAudioTime(this.tickToTime(newEnd.end)) : Infinity;
    // Too near for the sources to reach the audio thread in time, or for one
    // that an edit has just replaced: all begin again, together.
    if (Math.min(undoneAt, endsAt) <= clipHandoverTime(this._audioContext)) {
      // The bar that ends a count-in is ahead already, and stays where it is.
      if (!this._isHeld()) {
        this._clock.stop();
        this._clock.start(startLead(this._audioContext));
      }
      this._rescheduleFromHere();
      return;
    }
    if (newEnd) {
      this._dropFrom(newEnd.end);
      this._scheduler.resumeAt(newEnd.end);
    }
    this._scheduler.advance(this._clock.getTime());
  }

  /** The position is before the loop's end and what is scheduled runs to it or
   *  past it: a loop or tempo change moved the end into that part. Not so when
   *  the play ends before the loop does: it is still being scheduled. */
  private _isLoopEndPassedUnheard(): boolean {
    const loop = this._scheduler.loop;
    if (!loop || this._scheduler.scheduledTo < loop.end) return false;
    return this._position() < this._tempoMap.ticksToSeconds(loop.end);
  }

  /** Convenience — converts seconds to ticks. Same validation as setLoop,
   *  applied in seconds so the error names the caller's unit. */
  setLoopSeconds(enabled: boolean, startSec: number, endSec: number): void {
    assertValidLoopRange('Transport.setLoopSeconds', enabled, startSec, endSec, 'second');
    const startTick = this.timeToTick(startSec);
    const endTick = this.timeToTick(endSec);
    assertLoopRangeSpansATick(
      'Transport.setLoopSeconds',
      enabled,
      startSec,
      endSec,
      'second',
      startTick,
      endTick
    );
    this.setLoop(enabled, startTick, endTick);
  }

  /** Convenience — sets loop in samples. Same validation as setLoop. */
  setLoopSamples(enabled: boolean, startSample: Sample, endSample: Sample): void {
    assertValidLoopRange('Transport.setLoopSamples', enabled, startSample, endSample, 'sample');
    const startTick = this._sampleTimeline.samplesToTicks(startSample);
    const endTick = this._sampleTimeline.samplesToTicks(endSample);
    // Both ends can round to the same tick; check before any state changes.
    assertLoopRangeSpansATick(
      'Transport.setLoopSamples',
      enabled,
      startSample,
      endSample,
      'sample',
      startTick,
      endTick
    );
    this.setLoop(enabled, startTick, endTick);
  }

  // --- An engine that plays this transport ---

  /** For `NativePlayoutAdapter`: plays at `time`, and refuses the calls below
   *  until it is told `null`. Throws, and changes nothing, for lists that are none
   *  of a song's. When its ppqn cannot count one of the time signatures, none is
   *  used: the metronome is in 4/4, with a warning. */
  protected _playForEngine(time: MusicalTime | null): void {
    if (time === null) {
      this._isEnginePlaying = false;
      return;
    }
    const refused = musicalTimeProblem(time);
    if (refused !== null) throw new RangeError(`[waveform-playlist] Transport: ${refused}`);
    const tempoMap = TempoMap.fromTempos(this._ppqn, time.tempos);
    const meterMap = this._meterMapOf(time.meters);
    const isNewTempo = !isSameList(tempoMap.entries, this._tempoMap.entries);
    const isNewMeter = !isSameList(meterMap.entries, this._meterMap.entries);
    if (this._isOwnTime && (isNewTempo || isNewMeter)) {
      console.warn(
        '[waveform-playlist] Transport: the tempos and time signatures that were set on it are ' +
          'replaced by those of the arrangement the engine plays. Set them with ' +
          'arrangement.setMusicalTime()'
      );
    }
    this._isOwnTime = false;
    this._isEnginePlaying = true;
    if (isNewMeter) this._meterMap.replaceMeters(meterMap.entries);
    if (isNewTempo) this._replaceTempoMap(tempoMap);
    // Later in this task's microtasks: the arrangement has the new lists only
    // once every part has taken them, and a listener may read or set them.
    queueMicrotask(() => {
      if (isNewTempo) this._emit('tempochange', { bpm: this.getTempo(), atTick: 0 as Tick });
      if (isNewMeter) this._emit('meterchange', { ...this.getMeter(), atTick: 0 as Tick });
    });
  }

  /** The time signatures of a song in ticks. They are the metronome's and the
   *  count-in's alone: when one has no whole ticks here, a song plays on with none. */
  private _meterMapOf(meters: MusicalTime['meters']): MeterMap {
    const meterMap = new MeterMap(this._ppqn);
    if (meters.length === 0) return meterMap;
    const entries = meters.map(({ beat, numerator, denominator }) => ({
      tick: tickOfBeatUnits(beatUnits(beat), this._ppqn) as Tick,
      numerator,
      denominator,
    }));
    const problem = meterEntriesProblem(entries, this._ppqn);
    if (problem === null) meterMap.replaceMeters(entries);
    else {
      console.warn(
        `[waveform-playlist] Transport: its ppqn ${this._ppqn} cannot count the time signatures of ` +
          `the arrangement, so its metronome and count-in are in 4/4: ${problem}. ` +
          'Give the transport a larger ppqn'
      );
    }
    return meterMap;
  }

  /** The tempos and time signatures are this transport's to change, or `method` throws. */
  private _assertOwnTime(method: string): void {
    if (this._isEnginePlaying) {
      throw new Error(
        `[waveform-playlist] Transport.${method}: an engine plays this transport, and its ` +
          'arrangement owns the tempos and time signatures. Set them with ' +
          'arrangement.setMusicalTime()'
      );
    }
  }

  // --- Tempo ---

  /** Returns true when the tempo was applied, false when a defaulted (no
   *  atTick) write was refused because the tempo map has multiple entries —
   *  pass an explicit atTick to modify a multi-entry map (#407). */
  setTempo(bpm: number, atTick?: Tick, options?: SetTempoOptions): boolean {
    this._assertOwnTime('setTempo');
    if (atTick === undefined && this._tempoMap.entryCount > 1) {
      console.warn(
        '[waveform-playlist] Transport.setTempo: refusing defaulted tick-0 write of ' +
          bpm +
          ' BPM — the tempo map has ' +
          this._tempoMap.entryCount +
          ' entries. Pass an explicit atTick to modify a multi-entry tempo map.'
      );
      return false;
    }
    this._replaceTempoMap(this._tempoMap.withTempo(bpm, atTick, options));
    this._isOwnTime = true;
    this._emit('tempochange', { bpm, atTick: atTick ?? (0 as Tick) });
    return true;
  }

  getTempo(atTick?: Tick): number {
    return this._tempoMap.getTempo(atTick);
  }

  // --- Meter ---

  setMeter(numerator: number, denominator: number, atTick?: Tick): void {
    this._assertOwnTime('setMeter');
    this._meterMap.setMeter(numerator, denominator, atTick);
    this._isOwnTime = true;
    this._emit('meterchange', { numerator, denominator, atTick: atTick ?? (0 as Tick) });
  }

  getMeter(atTick?: Tick): MeterSignature {
    return this._meterMap.getMeter(atTick);
  }

  removeMeter(atTick: Tick): void {
    this._assertOwnTime('removeMeter');
    this._meterMap.removeMeter(atTick);
    this._isOwnTime = true;
    const meter = this._meterMap.getMeter(atTick);
    this._emit('meterchange', {
      numerator: meter.numerator,
      denominator: meter.denominator,
      atTick,
    });
  }

  clearMeters(): void {
    this._assertOwnTime('clearMeters');
    this._meterMap.clearMeters();
    this._isOwnTime = true;
    const meter = this._meterMap.getMeter();
    this._emit('meterchange', {
      numerator: meter.numerator,
      denominator: meter.denominator,
      atTick: 0 as Tick,
    });
  }

  clearTempos(): void {
    this._assertOwnTime('clearTempos');
    this._replaceTempoMap(this._tempoMap.withoutTempos());
    this._isOwnTime = true;
    this._emit('tempochange', { bpm: this._tempoMap.getTempo(), atTick: 0 as Tick });
  }

  /** Remove the tempo entry at exactly `atTick` (tick 0 is permanent — a
   *  no-op, like removeMeter's initial entry). Mirrors setTempo's loop-cache
   *  invalidation and event; the emitted bpm is the tempo now in force at
   *  the removed position. */
  removeTempo(atTick: Tick): void {
    this._assertOwnTime('removeTempo');
    this._replaceTempoMap(this._tempoMap.withoutTempo(atTick));
    this._isOwnTime = true;
    this._emit('tempochange', { bpm: this._tempoMap.getTempo(atTick), atTick });
  }

  barToTick(bar: number): Tick {
    return this._meterMap.barToTick(bar);
  }

  /** Snap a (possibly fractional) tick to the meter grid: `subdivision` is
   *  `{ ticks }`, `{ note, dotted?, triplet? }`, 'bar' or 'beat'; `mode` is
   *  'nearest' (default) | 'next' | 'previous'; `strength` 0–1 scales the
   *  move. Grid lines restart at each bar line, so odd meters stay aligned.
   *  Pure function over the (live) MeterMap. */
  quantizeTick(tick: number, subdivision: GridSubdivision, options?: QuantizeOptions): Tick {
    return quantizeTickOnGrid(this._meterMap, tick, subdivision, options);
  }

  tickToBar(tick: Tick): number {
    return this._meterMap.tickToBar(tick);
  }

  /** Convert transport time (seconds) to an integer tick position, using the tempo map. */
  timeToTick(seconds: number): Tick {
    return this._tempoMap.secondsToTicks(seconds) as Tick;
  }

  /** Convert transport time (seconds) to a fractional tick position — for
   *  sub-tick placement (e.g. a recorded note between ticks, before quantising). */
  timeToTickExact(seconds: number): number {
    return this._tempoMap.secondsToTicksExact(seconds);
  }

  /** Convert a tick position (integer Tick or the fractional value
   *  timeToTickExact returned) to transport time (seconds). */
  tickToTime(tick: number): number {
    return this._tempoMap.ticksToSeconds(tick);
  }

  // --- Metronome ---

  setMetronomeEnabled(enabled: boolean): void {
    this._metronomePlayer.setEnabled(enabled);
  }

  setMetronomeClickSounds(accent: AudioBuffer, normal: AudioBuffer): void {
    this._accentBuffer = accent;
    this._normalBuffer = normal;
    this._metronomePlayer.setClickSounds(accent, normal);
  }

  // --- Count-In ---

  static readonly MIN_COUNT_IN_BARS = 1;
  static readonly MAX_COUNT_IN_BARS = 8;

  setCountIn(enabled: boolean): void {
    this._countInEnabled = enabled;
  }

  setCountInBars(bars: number): void {
    const rounded = Math.round(bars);
    if (rounded < Transport.MIN_COUNT_IN_BARS) {
      console.warn(
        '[waveform-playlist] Transport.setCountInBars: clamping ' +
          bars +
          ' to ' +
          Transport.MIN_COUNT_IN_BARS
      );
      this._countInBars = Transport.MIN_COUNT_IN_BARS;
      return;
    }
    if (rounded > Transport.MAX_COUNT_IN_BARS) {
      console.warn(
        '[waveform-playlist] Transport.setCountInBars: clamping ' +
          bars +
          ' to ' +
          Transport.MAX_COUNT_IN_BARS
      );
      this._countInBars = Transport.MAX_COUNT_IN_BARS;
      return;
    }
    this._countInBars = rounded;
  }

  setCountInMode(mode: CountInMode): void {
    this._countInMode = mode;
  }

  setRecording(recording: boolean): void {
    this._recording = recording;
  }

  isCountingIn(): boolean {
    return this._countingIn || this._awaitingBar;
  }

  // --- Effects Hook ---

  /**
   * Insert an effects chain on a track, PRE-FADER: clip sources → `input` …
   * `output` → volume → pan → mute → master. Accepts any AudioNode chain
   * (native nodes, WAM plugins, Tone.js effects) — pass the same node twice
   * for a single-node effect. The transport owns both edges; do NOT connect
   * `output` to the master bus yourself (that would bypass the fader, pan
   * and mute). Calling again replaces the previous chain.
   *
   * `setTracks()` rebuilds every track node, dropping these hookups —
   * reconnect afterwards.
   */
  connectTrackEffects(trackId: TrackId, input: AudioNode, output: AudioNode): void {
    const trackNode = this._trackNodes.get(trackId);
    if (!trackNode) {
      console.warn('[waveform-playlist] connectTrackEffects: unknown trackId "' + trackId + '"');
      return;
    }
    trackNode.connectEffects(input, output);
  }

  /** Remove a track's effects chain and restore its direct routing. */
  disconnectTrackEffects(trackId: TrackId): void {
    const trackNode = this._trackNodes.get(trackId);
    if (!trackNode) {
      console.warn('[waveform-playlist] disconnectTrackEffects: unknown trackId "' + trackId + '"');
      return;
    }
    trackNode.disconnectEffects();
  }

  /** The master output AudioNode. Connect your own nodes (analyzers, recorders, etc.)
   *  in parallel. The transport already routes this to audioContext.destination. */
  get masterOutputNode(): AudioNode {
    return this._masterNode.output;
  }

  /**
   * Insert an effects chain on the master bus, between the master gain and
   * audioContext.destination. Accepts any AudioNode chain (Tone.js effects,
   * WAM plugins, native nodes). The caller is responsible for connecting the
   * chain's output to audioContext.destination. Calling again replaces the
   * previous chain. Parallel taps on `masterOutputNode` are unaffected.
   */
  connectMasterOutput(node: AudioNode): void {
    this._masterNode.connectEffects(node);
  }

  /** Remove the master effects chain and restore direct routing to audioContext.destination. */
  disconnectMasterOutput(): void {
    this._masterNode.disconnectEffects();
  }

  // --- Events ---

  on<K extends TransportEventType>(event: K, cb: TransportEvents[K]): void {
    if (!this._listeners.has(event)) {
      this._listeners.set(event, new Set());
    }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    this._listeners.get(event)!.add(cb as (...args: any[]) => void);
  }

  off<K extends TransportEventType>(event: K, cb: TransportEvents[K]): void {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    this._listeners.get(event)?.delete(cb as (...args: any[]) => void);
  }

  // --- Dispose ---

  dispose(): void {
    this.stop();
    this._disposed = true;
    for (const node of this._trackNodes.values()) {
      node.dispose();
    }
    this._trackNodes.clear();
    this._masterNode.dispose();
    this._timer.dispose();
    this._listeners.clear();
  }

  // --- Private ---

  private static _validateOptions(
    sampleRate: number,
    ppqn: number,
    tempo: number,
    numerator: number,
    denominator: number,
    lookahead: number,
    timerIntervalMs: number
  ): void {
    if (!isPositiveFinite(sampleRate)) {
      throw new Error(
        '[waveform-playlist] Transport: options.sampleRate must be a positive finite number, got ' +
          shownValue(sampleRate)
      );
    }
    // Core's rule checks the ppqn first, then the meter at it.
    const meter = meterProblem(numerator, denominator, ppqn);
    if (meter !== null) {
      throw new Error('[waveform-playlist] Transport: ' + meter);
    }
    const problem = tempoProblem(tempo);
    if (problem !== null) {
      throw new Error('[waveform-playlist] Transport: options.tempo: ' + problem);
    }
    if (lookahead <= 0) {
      throw new Error(
        '[waveform-playlist] Transport: schedulerLookahead must be positive, got ' +
          shownValue(lookahead)
      );
    }
    if (!(timerIntervalMs > 0) || timerIntervalMs >= lookahead * 1000) {
      throw new Error(
        '[waveform-playlist] Transport: timerIntervalMs must be positive and shorter than the lookahead (' +
          lookahead * 1000 +
          ' ms), got ' +
          shownValue(timerIntervalMs)
      );
    }
  }

  private _initAudioGraph(audioContext: AudioContext): void {
    this._masterNode = new MasterNode(audioContext);
    this._masterNode.connectOutput(audioContext.destination);

    const toAudioTime = (transportTime: number) => this._clock.toAudioTime(transportTime);

    this._clipPlayer = new ClipPlayer(audioContext, this._tempoMap, toAudioTime);
    this._metronomePlayer = new MetronomePlayer(
      audioContext,
      this._tempoMap,
      this._meterMap,
      this._masterNode.input,
      toAudioTime
    );

    this._scheduler.addListener(this._clipPlayer);
    this._scheduler.addListener(this._metronomePlayer);
  }

  private _initCountIn(audioContext: AudioContext, options: TransportOptions): void {
    const toAudioTime = (transportTime: number) => this._clock.toAudioTime(transportTime);
    this._countInPlayer = new CountInPlayer(
      audioContext,
      this._tempoMap,
      this._masterNode.input,
      toAudioTime
    );

    try {
      // A frequency that cannot be played makes the default click, with a
      // warning that names the option.
      const { accent, normal } = createDefaultClickSounds(audioContext, {
        accentFrequency: clickFrequency(
          options.accentFrequency,
          DEFAULT_ACCENT_FREQUENCY,
          'Transport: options.accentFrequency'
        ),
        normalFrequency: clickFrequency(
          options.normalFrequency,
          DEFAULT_NORMAL_FREQUENCY,
          'Transport: options.normalFrequency'
        ),
      });
      this._accentBuffer = accent;
      this._normalBuffer = normal;
      this._metronomePlayer.setClickSounds(accent, normal);
    } catch (err) {
      console.warn(
        '[waveform-playlist] Transport: failed to create default click sounds. ' +
          'Metronome and count-in will be silent until setMetronomeClickSounds() is called. ' +
          'Error: ' +
          String(err)
      );
    }
  }

  private _shouldCountIn(): boolean {
    if (!this._countInEnabled) return false;
    if (!this._accentBuffer || !this._normalBuffer) {
      console.warn('[waveform-playlist] Transport: count-in skipped — no click sounds loaded');
      return false;
    }
    if (this._countInMode === 'recording-only' && !this._recording) return false;
    return true;
  }

  private _startCountIn(endTime?: number): void {
    const currentTime = this._clock.getTime();
    this._countInStartPosition = currentTime;
    this._countingIn = true;
    this._playing = true;
    this._setEndTime(endTime);

    const playPositionTick = this.timeToTick(currentTime);
    const meter = this._meterMap.getMeter(playPositionTick);
    const totalBeats = meter.numerator * this._countInBars;

    // Calculate full bar duration in seconds — transition happens at the bar
    // boundary, not when the last beat is consumed. This gives the last beat
    // its full ring-out time.
    const bpmAtPosition = this._tempoMap.getTempo(playPositionTick);
    const ticksPerBeat = this._ppqn * (4 / meter.denominator);
    const countInTicks = totalBeats * ticksPerBeat;
    const countInTempoMap = new TempoMap(this._ppqn, bpmAtPosition);
    // Dedicated MeterMap locked to the meter at the play position — same
    // isolation as countInTempoMap. The count-in scheduler's tick space starts
    // at 0, so the main MeterMap's entries would be misinterpreted.
    const countInMeterMap = new MeterMap(this._ppqn, meter.numerator, meter.denominator);
    this._countInDuration = countInTempoMap.ticksToSeconds(countInTicks as Tick);

    this._countInScheduler = new Scheduler(countInTempoMap, {
      lookahead: this._schedulerLookahead,
      onError: (error) => this._emitError(error),
    });

    this._countInPlayer.configure({
      totalBeats,
      accentBuffer: this._accentBuffer!,
      normalBuffer: this._normalBuffer!,
      meterMap: countInMeterMap,
      tempoMap: countInTempoMap,
      onBeat: (beat, totalBeats) => {
        if (this._beatsBegun) this._beatsBegun.push({ beat, totalBeats });
        else this._emit('countIn', { beat, totalBeats });
      },
    });

    this._countInScheduler.addListener(this._countInPlayer);
    this._countInScheduler.reset(0);
    this._clock.seekTo(0);
    this._markRebasesHandled();
    this._clock.start(startLead(this._audioContext));
    // Use the main timer to drive the count-in scheduler (one Worker tick source, not two)
    this._timer.start();
    // The first click is due before the first tick comes.
    this._beatsBegun = [];
    this._countInScheduler.advance(this._clock.getTime());
  }

  /** `inTime`: the bar has not ended yet, so playback can be placed on its end;
   *  after a tick that came too late it begins at once. */
  private _finishCountIn(inTime: boolean): void {
    this._countInScheduler?.removeListener(this._countInPlayer);
    this._countInScheduler = null;
    // Don't silence — clicks are short one-shots (~40ms) that finish naturally.
    // The clock goes back before anyone is told: a listener reads the position,
    // and may pause, stop or seek.
    const at = this._countInStartPosition;
    if (inTime) {
      this._clock.shift(at - this._countInDuration);
    } else {
      this._clock.stop();
      this._clock.seekTo(at);
      this._clock.start(startLead(this._audioContext));
    }
    this._hold = { at, until: this._clock.toAudioTime(at) };
    this._countingIn = false;
    // Scheduled before the listeners are told, once: what one of them moves or
    // stops is dropped with everything else that is scheduled. The timer goes on.
    this._awaitingBar = true;
    this._scheduleFromPosition();
    // Ahead of the bar: _tick() tells them once it has come.
    if (!inTime) this._announcePlayback();
  }

  /** The bar that ends the count-in has come. For the `countInEnd` listeners the
   *  position is still where playback begins, so that a pause in one goes on
   *  from there. */
  private _announcePlayback(): void {
    this._awaitingBar = false;
    const run = this._playRun;
    if (this._hold) this._hold = { ...this._hold, until: Infinity };
    this._emit('countInEnd');
    if (this._playRun === run) this._hold = null;
    // Stopped by a listener, or restarted: that play() has begun by itself.
    if (this._playing && this._playRun === run) this._emit('play');
  }

  private _cancelCountIn(): void {
    this._countInPlayer.cancel();
    this._countInScheduler?.removeListener(this._countInPlayer);
    this._countInScheduler = null;
    this._countingIn = false;
    this._awaitingBar = false;
    // Stop the main timer (which was driving the count-in scheduler)
    this._timer.stop();
  }

  /** Install a new immutable TempoMap everywhere one is held. The count-in
   *  player is configured with its own dedicated map at each count-in start,
   *  so it is not on this list. */
  private _replaceTempoMap(next: TempoMap): void {
    this._tempoMap = next;
    this._scheduler.setTempoMap(next);
    this._sampleTimeline.setTempoMap(next);
    this._clipPlayer.setTempoMap(next);
    this._metronomePlayer.setTempoMap(next);
    // A bounded play(start, end) is defined in seconds; its tick bound moves
    // with the tempo.
    if (this._endTime !== undefined) {
      this._scheduler.setPlayEnd(next.secondsToTicks(this._endTime) as Tick);
    }
    this._followTempoChange();
  }

  /** The position keeps its seconds and the loop its ticks: a faster tempo can
   *  put the position past the loop's end, and playback goes on inside the
   *  loop. A wrap that has not been heard was made for the loop's old times. */
  private _followTempoChange(): void {
    const loop = this._scheduler.loop;
    if (!this._isRolling() || !loop) return;
    const isWrapUnheard = this._isWrapUnheard();
    if (!loop.ahead) {
      // The play ends before the loop now, or with it: with a wrap too, it ends.
      if (isWrapUnheard || this._isLoopEndPassedUnheard()) this._rescheduleFromHere();
      return;
    }
    const start = this._tempoMap.ticksToSeconds(loop.start);
    const end = this._tempoMap.ticksToSeconds(loop.end);
    const past = this._position() - end;
    if (past < 0 && !isWrapUnheard) {
      // The end can be nearer now than the next timer tick.
      this._scheduler.advance(this._clock.getTime());
      return;
    }
    const passes = past < 0 ? 0 : Math.floor(past / (end - start)) + 1;
    const shift = -passes * (end - start);
    if (this._hold) this._hold = { ...this._hold, at: this._hold.at + shift };
    this._rescheduleFromHere(shift);
  }

  /** A disposed transport has no timer or audio graph; a late play()/seek()
   *  must not report "playing" with nothing ticking. */
  private _refuseIfDisposed(what: string): boolean {
    if (!this._disposed) return false;
    console.warn(
      '[waveform-playlist] Transport: ' + what + '() on a disposed transport is ignored'
    );
    return true;
  }

  private _silenceAll(): void {
    this._clipPlayer.silence();
    this._metronomePlayer.silence();
    this._countInPlayer.silence();
  }

  private _applyMuteState(): void {
    const hasSolo = this._soloedTrackIds.size > 0;

    for (const [trackId, node] of this._trackNodes) {
      const isExplicitlyMuted = this._mutedTrackIds.has(trackId);
      const isSoloMuted = hasSolo && !this._soloedTrackIds.has(trackId);

      // Explicit mute takes precedence — a track that is both soloed AND muted stays muted
      node.setMute(isExplicitlyMuted || isSoloMuted);
    }
  }

  /** Route a scheduler listener failure to `error` subscribers, or to
   *  console.warn (once per listener and failure kind) when nobody is listening —
   *  the failure must stay visible either way. Subscribers are called on a
   *  microtask, after the scheduler window that produced the failure has
   *  completed: a handler that reacts with stop()/setTracks()/off() must not
   *  re-enter the listener iteration that is still running. */
  private _emitError(error: SchedulerListenerError): void {
    // Decide at DELIVERY time: a subscriber that unsubscribed or disposed the
    // transport between the failure and the microtask must not make the
    // failure vanish.
    queueMicrotask(() => {
      const listeners = this._listeners.get('error');
      if (listeners && listeners.size > 0) {
        this._emit('error', error);
      } else {
        this._errorLog.warnOnce(error);
      }
    });
  }

  private _emit<K extends TransportEventType>(
    event: K,
    ...args: Parameters<TransportEvents[K]>
  ): void {
    const listeners = this._listeners.get(event);
    if (listeners) {
      for (const cb of listeners) {
        try {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          (cb as (...a: any[]) => void)(...args);
        } catch (err) {
          console.warn(
            '[waveform-playlist] Transport "' + event + '" listener threw:',
            String(err)
          );
        }
      }
    }
  }
}

function assertFiniteSeconds(method: string, name: string, value: number): void {
  if (!Number.isFinite(value)) {
    throw new Error(
      '[waveform-playlist] Transport.' +
        method +
        ': ' +
        name +
        ' must be finite, got ' +
        shownValue(value)
    );
  }
}
