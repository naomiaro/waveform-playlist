/**
 * The tempo of the last engine on an arrangement, for the next one. The clips'
 * ticks stay in the arrangement and are beats of that tempo: at another one an
 * adapter that plays from ticks would not play a clip where its `start` is.
 *
 * Only one tempo for the whole timeline is kept. Not every adapter takes a
 * tempo at a tick, and one that has several refuses the next `setTempo(bpm)`,
 * with which an app gives a new engine its base tempo.
 */

import type { PlayoutAdapter } from './types';

export const DEFAULT_BPM = 120;

/** A beat past every clip: a tempo that is not there from the first beat to
 *  this one puts it at another time. */
const FAR_BEAT = 2 ** 23;

const lastTempos = new WeakMap<object, number>();

/** Whether `adapter` has `bpm` and no other tempo; `undefined` when it does not say. */
function playsAt(adapter: PlayoutAdapter | null, ppqn: number, bpm: number): boolean | undefined {
  if (!adapter?.ticksToSeconds) return undefined;
  const expected = (FAR_BEAT * 60) / bpm;
  return Math.abs(adapter.ticksToSeconds(FAR_BEAT * ppqn) / expected - 1) < 1e-9;
}

/** The engine's tempo is `bpm` now. `tick` is where it was set, when that was given. */
export function keepTempo(
  arrangement: object,
  adapter: PlayoutAdapter | null,
  ppqn: number,
  bpm: number,
  tick?: number
): void {
  if (playsAt(adapter, ppqn, bpm) ?? !tick) lastTempos.set(arrangement, bpm);
  else lastTempos.delete(arrangement);
}

/**
 * The tempo a new engine starts at when it is given none, which its adapter
 * gets here. An adapter that comes with a tempo of its own keeps it.
 */
export function startTempo(
  arrangement: object,
  adapter: PlayoutAdapter | null,
  ppqn: number
): number {
  const last = lastTempos.get(arrangement);
  if (last === undefined || playsAt(adapter, ppqn, last)) return last ?? DEFAULT_BPM;
  if (playsAt(adapter, ppqn, DEFAULT_BPM) === false) return DEFAULT_BPM;
  try {
    return adapter?.setTempo?.(last) === false ? DEFAULT_BPM : last;
  } catch (error) {
    console.warn(
      `[waveform-playlist/engine] EditorEngine: the adapter did not take the tempo of the engine before it (${last} bpm); starting at ${DEFAULT_BPM}:`,
      error
    );
    return DEFAULT_BPM;
  }
}
