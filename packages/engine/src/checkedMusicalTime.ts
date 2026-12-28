import {
  TempoMap,
  meterEntriesProblem,
  meterProblem,
  ppqnProblem,
  shownValue,
  type MusicalTime,
} from '@waveform-playlist/core';

/** Every beat of a meter is a whole number of ticks here: for a meter alone, before the ppqn is known. */
const ANY_PPQN = 960;

const fail = (problem: string): RangeError =>
  new RangeError(`[waveform-playlist] setMusicalTime: ${problem}`);

/**
 * A copy of what the app gave `setMusicalTime()`, or a throw: a `TypeError` for
 * something that is not two lists, a `RangeError` for a list that cannot be
 * played. The copy names the ppqn it is counted in: its own, else `enginePpqn`.
 * That is `null` before the first engine: whether a time signature is on a bar
 * line cannot be said then, and the first engine checks it.
 */
export function checkedMusicalTime(time: unknown, enginePpqn: number | null): MusicalTime {
  const { ppqn: given, tempos, meters } = Object(time) as Partial<MusicalTime>;
  const problem = given === undefined ? null : ppqnProblem(given);
  if (problem !== null) throw fail(problem);
  const ppqn = given ?? enginePpqn;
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
  return {
    ...(ppqn !== null && { ppqn }),
    tempos: checkedTempos(tempos as MusicalTime['tempos'], ppqn ?? ANY_PPQN),
    meters: checkedMeters(meters as MusicalTime['meters'], ppqn),
  };
}

function checkedTempos(tempos: MusicalTime['tempos'], ppqn: number): MusicalTime['tempos'] {
  if (tempos.length === 0) return [];
  try {
    return TempoMap.fromTempos(ppqn, tempos).entries.map(({ tick, bpm, interpolation }) => ({
      tick,
      bpm,
      interpolation,
    }));
  } catch (error) {
    throw fail((error as Error).message.replace('[waveform-playlist] TempoMap: ', ''));
  }
}

function checkedMeters(meters: MusicalTime['meters'], ppqn: number | null): MusicalTime['meters'] {
  if (meters.length === 0) return [];
  const problem = ppqn === null ? orderProblem(meters) : meterEntriesProblem(meters, ppqn);
  if (problem !== null) throw fail(problem);
  return meters.map(({ tick, numerator, denominator }) => ({ tick, numerator, denominator }));
}

/** `meterEntriesProblem`, without what needs the ppqn. */
function orderProblem(meters: MusicalTime['meters']): string | null {
  if (meters[0].tick !== 0) {
    return `the first time signature must be at tick 0, got ${shownValue(meters[0].tick)}`;
  }
  for (const [i, { tick, numerator, denominator }] of meters.entries()) {
    const problem = meterProblem(numerator, denominator, ANY_PPQN);
    if (problem !== null) return `entry ${i}: ${problem}`;
    if (!Number.isSafeInteger(tick) || (i > 0 && !(tick > meters[i - 1].tick))) {
      return `entry ${i}: tick must be a whole number after the one before it, got ${shownValue(tick)}`;
    }
  }
  return null;
}
