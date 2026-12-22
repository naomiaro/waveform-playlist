/** Branded type for tick positions — prevents accidentally passing seconds where ticks are expected. */
declare const __tick: unique symbol;
export type Tick = number & { readonly [__tick]: never };

/** Branded type for sample counts — prevents accidentally passing seconds where samples are expected. */
declare const __sample: unique symbol;
export type Sample = number & { readonly [__sample]: never };

/** Branded type for AudioContext frames (the Clock's unit, at `audioContext.sampleRate`).
 *  Distinct from `Sample` (the SampleTimeline's `sampleRate` option, which may
 *  differ from the context's) so the two rates cannot be mixed silently. Like
 *  `Sample`, it does not distinguish frames of different AudioContexts (e.g. an
 *  offline render context at another rate). */
declare const __contextFrame: unique symbol;
export type ContextFrame = number & { readonly [__contextFrame]: never };

export interface SchedulerEvent {
  /** Tick position (integer) on the timeline */
  tick: Tick;
}

export interface SchedulerListener<T extends SchedulerEvent> {
  /** Generate events in the tick window [fromTick, toTick) */
  generate(fromTick: Tick, toTick: Tick): T[];
  /** Realize an event (create audio nodes, start sources) */
  consume(event: T): void;
  /** Position jumped (loop/seek) — listeners may stop and re-schedule as appropriate
   *  (ClipPlayer stops its sources when the new position is heard and creates mid-clip
   *  restarts; MetronomePlayer is a no-op since clicks are short one-shots that finish
   *  naturally). At a loop wrap the clock has already moved. */
  onPositionJump(newTick: Tick): void;
  /** Stop all active audio immediately */
  silence(): void;
}

export interface TransportOptions {
  /** Sample rate for SampleTimeline. Default: audioContext.sampleRate */
  sampleRate?: number;
  /** Ticks per quarter note. Default: 960 */
  ppqn?: number;
  /** Initial tempo in BPM. Default: 120 */
  tempo?: number;
  /** Time signature numerator. Default: 4 */
  numerator?: number;
  /** Time signature denominator. Default: 4 */
  denominator?: number;
  /** How far ahead to schedule audio, in seconds. Default: 0.2 */
  schedulerLookahead?: number;
  /** Scheduling tick cadence in milliseconds (a Worker setTimeout loop).
   *  Must be shorter than the lookahead. Default: 25 */
  timerIntervalMs?: number;
  /** Accent click frequency in Hz. Default: 1000. One that is not a finite number above 0 makes the default click, with a warning. */
  accentFrequency?: number;
  /** Normal click frequency in Hz. Default: 800. One that is not a finite number above 0 makes the default click, with a warning. */
  normalFrequency?: number;
}

/** Public return type for getMeter() */
export interface MeterSignature {
  numerator: number;
  denominator: number;
}

/** Storage entry for MeterMap */
export interface MeterEntry {
  /** Tick position where this meter starts */
  tick: Tick;
  /** Time signature numerator (e.g., 6 in 6/8) */
  numerator: number;
  /** Time signature denominator (e.g., 8 in 6/8) */
  denominator: number;
  /** Cached cumulative bar count from tick 0 to this entry. Derived — do not set manually. */
  readonly barAtTick: number;
}

/** How to interpolate tempo from the previous entry to this one.
 *  'step' = instant jump (default). 'linear' = linear ramp.
 *  { type: 'curve', slope } = Möbius-Ease curve (slope 0-1 exclusive). */
export type TempoInterpolation =
  | 'step'
  | 'linear'
  | { readonly type: 'curve'; readonly slope: number };

export interface TempoEntry {
  /** Tick position where this tempo starts */
  readonly tick: Tick;
  /** Beats per minute */
  readonly bpm: number;
  /** How to arrive at this BPM from the previous entry */
  readonly interpolation: TempoInterpolation;
  /** Cached cumulative seconds up to this tick (for O(log n) lookup). Derived — do not set manually. */
  readonly secondsAtTick: number;
}

export interface TransportPosition {
  /** 1-indexed bar number */
  bar: number;
  /** 1-indexed beat within bar */
  beat: number;
  /** Sub-beat tick remainder (0 to ppqn-1). Named subTick to avoid
   *  collision with SchedulerEvent.tick (absolute timeline position).
   *  Not branded Tick — a remainder within a beat, not an absolute position. */
  subTick: number;
}

/** Count-in mode: 'always' plays count-in on every play(), 'recording-only' only when recording. */
export type CountInMode = 'always' | 'recording-only';

/** Payload emitted with the 'countIn' transport event.
 *  Example: beat=1, totalBeats=4 means "first of four beats". */
export interface CountInEventData {
  /** Current beat number (1-indexed) */
  beat: number;
  /** Total number of beats in the count-in */
  totalBeats: number;
}

/** Payload emitted with the 'tempochange' transport event. */
export interface TempoChangeEventData {
  /** The new BPM value */
  bpm: number;
  /** Tick position where the tempo was set */
  atTick: Tick;
}

/** Payload emitted with the 'meterchange' transport event.
 *  After removeMeter/clearMeters, reflects the resulting meter at that position. */
export interface MeterChangeEventData {
  /** Time signature numerator */
  numerator: number;
  /** Time signature denominator */
  denominator: number;
  /** Tick position where the meter was set or removed */
  atTick: Tick;
}

/** Payload of the transport `error` event and the Scheduler `onError` option:
 *  a scheduler listener (ClipPlayer, MetronomePlayer, CountInPlayer, or a
 *  custom one) threw. The scheduler skipped the failing unit of work — that
 *  listener's window (`generate`), that one event (`consume`) or that one
 *  jump (`positionJump`) — and kept going; the host decides what to do.
 *  Discriminated on `phase`, so the context each phase carries is required,
 *  not optional. */
export type SchedulerListenerError =
  | (SchedulerListenerErrorBase & {
      readonly phase: 'generate';
      /** The window [fromTick, toTick) that generate() was asked for */
      readonly fromTick: Tick;
      readonly toTick: Tick;
    })
  | (SchedulerListenerErrorBase & {
      readonly phase: 'consume';
      /** The event being consumed */
      readonly event: SchedulerEvent;
    })
  | (SchedulerListenerErrorBase & {
      readonly phase: 'positionJump';
      /** The tick the scheduler jumped to (the loop start) */
      readonly tick: Tick;
    });

interface SchedulerListenerErrorBase {
  /** The listener that threw */
  readonly listener: SchedulerListener<SchedulerEvent>;
  /** The thrown value, unchanged */
  readonly error: unknown;
}
