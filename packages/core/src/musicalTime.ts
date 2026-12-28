/**
 * The tempos and time signatures of a timeline as plain data: what an arrangement
 * owns (`arrangement.musicalTime`) and an engine tells its playout adapter
 * (`PlayoutAdapter.setMusicalTime()`).
 */
import type { MeterEntry } from './utils/meterDetection';

/** How to interpolate tempo from the previous entry to this one.
 *  'step' = instant jump (default). 'linear' = linear ramp.
 *  { type: 'curve', slope } = Möbius-Ease curve (slope 0-1 exclusive). */
export type TempoInterpolation =
  | 'step'
  | 'linear'
  | { readonly type: 'curve'; readonly slope: number };

/** A tempo from `tick` on. */
export interface TempoChange {
  /** Where it is reached: a whole number of 0 or more. */
  readonly tick: number;
  /** Beats per minute. */
  readonly bpm: number;
  /** How it is reached from the tempo before it. Default: `'step'`. */
  readonly interpolation?: TempoInterpolation;
}

/** Every tempo and time signature that was set, in tick order, each list from
 *  tick 0 on. An empty list: nothing was set, which is 120 bpm and 4/4. */
export interface MusicalTime {
  /** The ticks of a quarter note in both lists: a whole number from 1. Left out:
   *  those of whoever reads them (for an arrangement, of the engine that plays it). */
  readonly ppqn?: number;
  readonly tempos: readonly TempoChange[];
  readonly meters: readonly Readonly<MeterEntry>[];
}
