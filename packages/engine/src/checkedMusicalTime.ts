import {
  beatOfUnits,
  beatUnits,
  musicalTimeProblem,
  shownValue,
  type MusicalTime,
} from '@waveform-playlist/core';
import { freezeTimeInDevelopment } from './arrangement/devFreeze';

/** On the beat grid, where places are compared. */
const onGrid = (beat: number): number => beatOfUnits(beatUnits(beat));

/**
 * A copy of what the app gave `setMusicalTime()`, or a throw: a `TypeError` for
 * something that is not two lists, a `RangeError` for a list that cannot be
 * played.
 */
export function checkedMusicalTime(given: unknown): MusicalTime {
  const { tempos, meters } = Object(given) as Partial<MusicalTime>;
  for (const [name, list] of [
    ['tempos', tempos],
    ['meters', meters],
  ] as const) {
    if (!Array.isArray(list) || list.some((entry) => typeof entry !== 'object' || !entry)) {
      throw new TypeError(
        `[waveform-playlist] setMusicalTime: ${name} must be a list of objects, got ${shownValue(list)}`
      );
    }
  }
  const time = { tempos, meters } as MusicalTime;
  const problem = musicalTimeProblem(time);
  if (problem !== null) throw new RangeError(`[waveform-playlist] setMusicalTime: ${problem}`);
  return freezeTimeInDevelopment({
    tempos: time.tempos.map(({ beat, bpm, interpolation = 'step' }) => ({
      beat: onGrid(beat),
      bpm,
      interpolation,
    })),
    meters: time.meters.map(({ beat, numerator, denominator }) => ({
      beat: onGrid(beat),
      numerator,
      denominator,
    })),
  });
}
