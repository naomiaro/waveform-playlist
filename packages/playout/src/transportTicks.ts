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

type TransportState = Pick<ReturnType<typeof getTransport>, 'state'>;

/**
 * Whether an event that fires now may start something. Tone processes its ticks
 * up to 50 ms late: a Transport that has been paused or stopped still fires the
 * events of the ticks before that, after everything was silenced. Asked of the
 * Transport the event is on: an offline render has its own.
 */
export function mayStartFrom(transport: TransportState): boolean {
  return transport.state === 'started';
}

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

/**
 * Whether an event at `tick`, for something that begins at `seconds`, is left
 * to a Transport that is at `position`. The seconds count too: after an app
 * slowed Tone's tempo itself, something that began before the position can have
 * its tick still to come.
 */
export function isLeftToEvent(tick: number, seconds: number, position: number): boolean {
  return tick >= firstEventTick(position) && seconds >= position;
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

/** A wrap of the loop: at the context time `time` the Transport went back. */
export interface LoopWrap {
  time: number;
  loopStart: number;
  loopEnd: number;
}

/** A stretch of a running play that ends at the context time `until`, if it does. */
export interface RunningStretch extends RunningPosition {
  until?: number;
}

/**
 * What a running Transport has scheduled and is not heard yet: one stretch, or,
 * when it has wrapped ahead of what is heard, one for each pass. `wraps` are the
 * loop's wraps in order; those already heard are left out.
 */
export function runningStretches(wraps: readonly LoopWrap[]): RunningStretch[] {
  const running = runningPosition();
  const ahead = wraps.filter((wrap) => wrap.time > running.time);
  if (ahead.length === 0) return [running];
  const passes = ahead.map((wrap, i) => {
    const time = i === 0 ? running.time : ahead[i - 1].time;
    const audible = i === 0 ? wrap.loopEnd - (wrap.time - time) : ahead[i - 1].loopStart;
    return { time, audible, scheduling: wrap.loopEnd, until: wrap.time };
  });
  const last = ahead[ahead.length - 1];
  return [...passes, { ...running, time: last.time, audible: last.loopStart }];
}

export function runningPosition(): RunningPosition {
  const context = getContext();
  const now = context.now();
  const lookAhead = context.lookAhead ?? 0;
  const scheduling = getTransport().getSecondsAtTime(now);
  return { time: now - lookAhead, audible: Math.max(0, scheduling - lookAhead), scheduling };
}
