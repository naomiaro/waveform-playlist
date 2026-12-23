import { getContext, getTransport } from 'tone';

/**
 * Tone fires events on whole ticks, and rounds in two ways: `schedule()` keeps
 * an event at the FLOOR of its tick, while a Transport that starts (or loops
 * back) at a fraction of a tick visits the ROUNDED tick first, then every one
 * after it. So an event scheduled exactly where the Transport starts may never
 * fire (Tone 15.1 and 15.5). Whatever starts at or near the position is
 * therefore decided in ticks: an event below `firstEventTick` is started by
 * hand, one from it on fires.
 */

/** The tick `Transport.schedule(…, seconds)` keeps an event at. */
export function eventTick(seconds: number): number {
  return Math.floor(getTransport().toTicks(seconds));
}

/**
 * The first tick whose events are left to the Transport, when it is at
 * `position` (seconds): the one after the tick it is on, so it is always
 * visited, also when the clock has not been through the last ticks yet.
 */
export function firstEventTick(position: number): number {
  return Math.round(getTransport().toTicks(position)) + 1;
}

/** `seconds`, or later the middle of the first tick that is visited from `position`. */
export function reachableTime(seconds: number, position: number): number {
  const transport = getTransport();
  return Math.max(seconds, (firstEventTick(position) + 0.5) / transport.toTicks(1));
}

/** Where a running Transport is, from one reading of the clock. */
export interface RunningPosition {
  /** The context's time now: a source started then is heard at `audible`. */
  time: number;
  /** The position heard at `time`, in seconds. */
  audible: number;
  /** The position the Transport schedules at, the lookahead later, in seconds. */
  scheduling: number;
}

export function runningPosition(): RunningPosition {
  const context = getContext();
  const now = context.now();
  const lookAhead = context.lookAhead ?? 0;
  const scheduling = getTransport().getSecondsAtTime(now);
  return { time: now - lookAhead, audible: Math.max(0, scheduling - lookAhead), scheduling };
}
