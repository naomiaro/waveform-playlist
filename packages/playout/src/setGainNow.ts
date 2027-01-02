import type { Param } from 'tone';

/**
 * Sets the gain of a fader or a mute at once, also while the context is
 * suspended. Tone's own setter (`param.value = value`) schedules the value
 * `lookAhead` ahead, 0.1 s: too late for a hand on a fader, and beside a write
 * that acts now it sounds a second time.
 */
export function setGainNow<Unit extends 'gain' | 'decibels'>(
  param: Param<Unit>,
  value: number
): void {
  const now = param.immediate();
  param.setValueAtTime(value as never, now);
  // What an app has scheduled on it ends, as it does with Tone's setter. After
  // the new value, which is never missing in between.
  param.cancelScheduledValues(now + param.sampleTime);
}
