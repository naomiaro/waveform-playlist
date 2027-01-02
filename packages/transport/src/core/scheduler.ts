import type { Tick, SchedulerEvent, SchedulerListener, SchedulerListenerError } from '../types';
import type { TempoMap } from '@waveform-playlist/core';
import { assertValidLoopRange, assertLoopRangeSpansATick } from './loop-range';

export interface SchedulerOptions {
  lookahead?: number;
  /** Called when the scheduler wraps at loopEnd, before the listeners'
   *  onPositionJump(). Receives loopStart, loopEnd, and the time advance() was
   *  given, so the Transport can compute the correct clock seek target without
   *  re-reading the live AudioContext.currentTime, and how far the clock has to
   *  move (below 0): a pass, and the whole passes missed by a late advance(). For a second wrap in one
   *  advance() that time is where the first one put the clock. */
  onLoop?: (
    loopStartSeconds: number,
    loopEndSeconds: number,
    currentTimeSeconds: number,
    shiftSeconds: number
  ) => void;
  /** Called when a listener's generate(), consume() or onPositionJump()
   *  throws. The failing listener is skipped for that window (consume: that
   *  event; positionJump: that jump) and the remaining listeners/events still
   *  run. Without a handler the failure is reported with console.warn, once
   *  per listener and failure kind, so it is never silent. */
  onError?: (error: SchedulerListenerError) => void;
}

/** One-line description of a listener failure for the console fallback. */
export function formatSchedulerListenerError(error: SchedulerListenerError): string {
  const where =
    error.phase === 'consume'
      ? ' at tick ' + error.event.tick
      : error.phase === 'generate'
        ? ' for ticks [' + error.fromTick + ', ' + error.toTick + ')'
        : ' jumping to tick ' + error.tick;
  return (
    'scheduler listener threw during ' +
    error.phase +
    '()' +
    where +
    ': ' +
    describeError(error.error)
  );
}

function describeError(error: unknown): string {
  return error instanceof Error ? error.name + ': ' + error.message : String(error);
}

/** Distinct failure kinds reported per listener before the log goes quiet
 *  for that listener — enough to see a progression of different faults,
 *  bounded so a listener that throws a fresh message every tick cannot flood. */
const MAX_LOGGED_KINDS_PER_LISTENER = 16;

/**
 * Console fallback for listener failures when no handler is subscribed. A
 * listener that fails on every window would otherwise log ~40 lines a second
 * for the whole playback, so each distinct failure (listener, phase, error
 * name + message) is reported once; a NEW kind of failure from the same
 * listener is still reported.
 */
export class ListenerErrorLog {
  private readonly _seen = new WeakMap<object, Set<string>>();

  constructor(private readonly _prefix: string) {}

  warnOnce(error: SchedulerListenerError): void {
    let kinds = this._seen.get(error.listener);
    if (!kinds) {
      kinds = new Set();
      this._seen.set(error.listener, kinds);
    }
    const kind = error.phase + '|' + describeError(error.error);
    if (kinds.has(kind) || kinds.size >= MAX_LOGGED_KINDS_PER_LISTENER) return;
    kinds.add(kind);
    console.warn(
      this._prefix +
        formatSchedulerListenerError(error) +
        ' (further failures of this kind are not logged; subscribe to the "error" event to handle them)'
    );
  }
}

export class Scheduler<T extends SchedulerEvent> {
  private _lookahead: number;
  private _rightEdge = 0; // integer ticks
  private _listeners: Set<SchedulerListener<T>> = new Set();
  private _loopEnabled = false;
  private _loopStart = 0; // integer ticks
  private _loopEnd = 0; // integer ticks
  /** The cursor is at loopEnd and the loop goes on (a tempo change moved it
   *  there, a time just before it, or a play that ends there): the next
   *  advance() wraps, unless the play ends there. */
  private _wrapDue = false;
  private _playEnd: number | null = null; // integer ticks; hard end bound (non-loop)
  private _onLoop: SchedulerOptions['onLoop'] | undefined;
  private _onError: ((error: SchedulerListenerError) => void) | undefined;
  private readonly _errorLog = new ListenerErrorLog('[waveform-playlist] Scheduler: ');
  private _tempoMap: TempoMap;
  /** The map an advance() in progress started with; null between calls. */
  private _advancingWith: TempoMap | null = null;

  constructor(tempoMap: TempoMap, options: SchedulerOptions = {}) {
    this._tempoMap = tempoMap;
    this._lookahead = options.lookahead ?? 0.2;
    this._onLoop = options.onLoop;
    this._onError = options.onError;
  }

  /** Swap in a new (immutable) TempoMap. The scheduling cursor is re-anchored
   *  through seconds — the window already handed to listeners (in seconds)
   *  stays covered, so the next advance() neither regenerates it nor stalls
   *  until the clock catches up with the old edge's new tick value. If that
   *  puts the cursor at or past loopEnd (a faster tempo while looping) it is
   *  clamped to loopEnd and the next advance() wraps immediately. Loop bounds
   *  stay in ticks (they are musical positions); a seconds-defined play end
   *  is the Transport's to recompute. Called from inside advance() (a
   *  listener's generate()/consume() swapping the map directly) the swap is
   *  recorded and the re-anchor happens when that window completes — the
   *  window in progress keeps the TEMPO map it started with (loop bounds and
   *  the MeterMap are not snapshotted). Audio already scheduled in the
   *  lookahead keeps its old-tempo timing. */
  setTempoMap(tempoMap: TempoMap): void {
    if (this._advancingWith === null) {
      this._reanchorCursor(this._tempoMap, tempoMap);
    }
    this._tempoMap = tempoMap;
  }

  addListener(listener: SchedulerListener<T>): void {
    this._listeners.add(listener);
  }

  removeListener(listener: SchedulerListener<T>): void {
    this._listeners.delete(listener);
  }

  /** Primary API — ticks as source of truth. Throws on a non-finite or
   *  inverted/empty range when `enabled`; the previous loop stays in force. */
  setLoop(enabled: boolean, startTick: Tick, endTick: Tick): void {
    assertValidLoopRange('Scheduler.setLoop', enabled, startTick, endTick, 'tick');
    const end = Math.round(endTick);
    // Set again with the same end, it still goes back there.
    this._wrapDue &&= this._loopEnabled && enabled && end === this._loopEnd;
    this._loopEnabled = enabled;
    this._loopStart = Math.round(startTick);
    this._loopEnd = end;
  }

  /** The loop in ticks, null when it is off. `ahead`: the cursor is on its way
   *  to the loop's end; false once events are generated past it. */
  get loop(): { readonly start: Tick; readonly end: Tick; readonly ahead: boolean } | null {
    if (!this._loopEnabled) return null;
    return {
      start: this._loopStart as Tick,
      end: this._loopEnd as Tick,
      ahead: this._loopIsAhead(),
    };
  }

  /** How far events have been generated, in ticks. */
  get scheduledTo(): Tick {
    return this._rightEdge as Tick;
  }

  /** Convenience — converts seconds to ticks via TempoMap */
  setLoopSeconds(enabled: boolean, startSec: number, endSec: number): void {
    assertValidLoopRange('Scheduler.setLoopSeconds', enabled, startSec, endSec, 'second');
    const startTick = this._tempoMap.secondsToTicks(startSec) as Tick;
    const endTick = this._tempoMap.secondsToTicks(endSec) as Tick;
    assertLoopRangeSpansATick(
      'Scheduler.setLoopSeconds',
      enabled,
      startSec,
      endSec,
      'second',
      startTick,
      endTick
    );
    this.setLoop(enabled, startTick, endTick);
  }

  /** Hard end bound (ticks): the lookahead window never
   *  generates events at or beyond this tick, so audio (metronome clicks, clips)
   *  can't be scheduled past the playback end and sound a beat into the next
   *  (nonexistent) bar. Null = unbounded. Set from the end of the Transport's
   *  play. An end at or before loopEnd is reached first, and the loop does not
   *  wrap; one past loopEnd is never reached while the loop goes on. */
  setPlayEnd(endTick: Tick | null): void {
    this._playEnd = endTick == null ? null : Math.round(endTick);
  }

  /** Moves the cursor back to `tick` when it is past it: what the listeners
   *  were given from there on is theirs to drop, and is generated again when
   *  the window gets there. */
  rewindTo(tick: Tick): void {
    this._rightEdge = Math.min(this._rightEdge, Math.round(tick));
  }

  /**
   * Puts the cursor at `tick`, which playback has not reached: the events up to
   * there stand. At the loop's end the next advance() wraps.
   * @internal
   */
  resumeAt(tick: Tick): void {
    this._rightEdge = Math.round(tick);
    this._wrapDue = this._loopEnabled && this._rightEdge === this._loopEnd;
  }

  /** Reset scheduling cursor. Takes seconds (from Clock), converts to integer
   *  ticks — secondsToTicks rounds once here; the cursor is always whole ticks. */
  reset(timeSeconds: number): void {
    this._rightEdge = this._tempoMap.secondsToTicks(timeSeconds);
    // A time less than a tick before loopEnd can round to it, and is still
    // before it: the loop goes on.
    this._wrapDue =
      this._loopEnabled &&
      this._rightEdge === this._loopEnd &&
      timeSeconds < this._tempoMap.ticksToSeconds(this._loopEnd as Tick);
  }

  /** Advance the scheduling window. Takes seconds (from Clock), converts to ticks. */
  advance(currentTimeSeconds: number): void {
    // One map for the whole window: a listener callback may swap the map
    // and must not change the conversions of the window already being
    // generated. A swap made meanwhile is applied to the cursor on exit.
    const tempoMap = this._tempoMap;
    this._advancingWith = tempoMap;
    try {
      this._advanceWith(tempoMap, currentTimeSeconds);
    } finally {
      this._advancingWith = null;
      if (this._tempoMap !== tempoMap) {
        this._reanchorCursor(tempoMap, this._tempoMap);
      }
    }
  }

  private _advanceWith(tempoMap: TempoMap, currentTimeSeconds: number): void {
    const targetTick = tempoMap.secondsToTicks(currentTimeSeconds + this._lookahead);

    // Playback at or past loopEnd (a play or a seek from there, a loop set
    // behind the position) goes on without looping.
    if (this._loopIsAhead()) {
      let remaining = targetTick - this._rightEdge;
      let now = currentTimeSeconds;

      while (remaining > 0) {
        const distToEnd = this._loopEnd - this._rightEdge;
        if (distToEnd > remaining) {
          this._generateAndConsume(this._rightEdge, this._rightEdge + remaining);
          this._rightEdge += remaining;
          break;
        }
        if (distToEnd > 0) {
          // Generate up to loopEnd …
          this._generateAndConsume(this._rightEdge, this._loopEnd);
        }
        // … then wrap. A cursor already at loopEnd (clamped there after a
        // tempo swap) wraps without generating anything first.
        // The clock moves before the listeners jump: what they stop and start
        // is timed with it, and the wrap is heard at loopEnd, not now. Passes
        // the time advance() was given, not a live re-read of the clock.
        const loopStartSeconds = tempoMap.ticksToSeconds(this._loopStart as Tick);
        const loopEndSeconds = tempoMap.ticksToSeconds(this._loopEnd as Tick);
        // An advance() that comes more than a pass late skips the whole passes
        // it missed.
        const loopStart = this._loopStart;
        const passSeconds = loopEndSeconds - loopStartSeconds;
        const missed = Math.max(0, Math.floor((now - loopEndSeconds) / passSeconds));
        now -= missed * passSeconds;
        this._onLoop?.(loopStartSeconds, loopEndSeconds, now, -(missed + 1) * passSeconds);
        // Where that puts the clock, for a loop so short that it wraps again.
        now = loopStartSeconds - (loopEndSeconds - now);
        for (const listener of this._listeners) {
          try {
            listener.onPositionJump(this._loopStart as Tick);
          } catch (err) {
            this._reportError({
              phase: 'positionJump',
              listener,
              tick: this._loopStart as Tick,
              error: err,
            });
          }
        }
        this._rightEdge = loopStart;
        this._wrapDue = false;
        remaining = tempoMap.secondsToTicks(now + this._lookahead) - this._rightEdge;
      }
      return;
    }

    // Clamp the lookahead window to the play-end bound so nothing is generated at or
    // beyond it (generate() uses `tick < toTick`, so the boundary tick is excluded).
    const bound = this._playEnd !== null && targetTick > this._playEnd ? this._playEnd : targetTick;
    if (bound > this._rightEdge) {
      this._generateAndConsume(this._rightEdge, bound);
      this._rightEdge = bound;
      // The play ends where the loop does: given a later end, it loops.
      if (bound === this._loopEnd) this._wrapDue = true;
    }
  }

  private _loopIsAhead(): boolean {
    return (
      this._loopEnabled &&
      this._loopEnd > this._loopStart &&
      // An end inside the loop is reached before the loop's own.
      !(this._playEnd !== null && this._playEnd <= this._loopEnd) &&
      (this._rightEdge < this._loopEnd || this._wrapDue)
    );
  }

  /** Move the cursor from `previous`-map ticks to `next`-map ticks through
   *  seconds, clamped to loopEnd so a faster tempo cannot strand it past the
   *  loop (the next advance() then wraps). */
  private _reanchorCursor(previous: TempoMap, next: TempoMap): void {
    if (previous === next) return;
    const edgeSeconds = previous.ticksToSeconds(this._rightEdge as Tick);
    let edge: number = next.secondsToTicks(edgeSeconds);
    if (this._loopIsAhead() && edge >= this._loopEnd) {
      edge = this._loopEnd;
      this._wrapDue = true;
    } else if (edge !== this._loopEnd) {
      // A play that ended with the loop ends after it now, and did not loop.
      this._wrapDue = false;
    }
    this._rightEdge = edge;
  }

  private _generateAndConsume(fromTick: number, toTick: number): void {
    for (const listener of this._listeners) {
      let events: T[];
      try {
        events = listener.generate(fromTick as Tick, toTick as Tick);
      } catch (err) {
        this._reportError({
          phase: 'generate',
          listener,
          fromTick: fromTick as Tick,
          toTick: toTick as Tick,
          error: err,
        });
        continue;
      }
      for (const event of events) {
        try {
          listener.consume(event);
        } catch (err) {
          this._reportError({ phase: 'consume', listener, event, error: err });
        }
      }
    }
  }

  private _reportError(error: SchedulerListenerError): void {
    if (this._onError) {
      this._onError(error);
      return;
    }
    this._errorLog.warnOnce(error);
  }
}
