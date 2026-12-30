/**
 * Places in a song are beats, and they are compared on one grid.
 *
 * A beat is a quarter note, counted from 0, in every time signature. Doubles
 * cannot be compared exactly, so a beat is compared in whole units of this
 * grid, as a clip's seconds are (`clipTimeUnits`), and an edit stores
 * `beatOfUnits(units)`.
 *
 * The grid is 322,560 units per quarter note (2^10 · 3^2 · 5 · 7): every tick
 * of 24, 96, 192, 480, 960 and 15360 ppqn is on it, and so are the thirds,
 * fifths, sevenths and ninths of a beat. Another place goes to the nearest
 * unit, at most 0.78 µs away at 120 bpm.
 */

import { shownValue } from './shownValue';

/** Units of the beat grid in one quarter note. */
export const BEAT_UNITS_PER_QUARTER = 322_560;

/**
 * Beats end here: a place must be less than 2^32 quarter notes. From 2^51
 * units on, a beat no longer reads back as the unit an edit stored.
 */
export const BEAT_LIMIT = 2 ** 32;

/** A beat as whole units of the grid. Beats less than a unit apart are the same place. */
export function beatUnits(beat: number): number {
  return Math.round(beat * BEAT_UNITS_PER_QUARTER);
}

/** Units of the grid as a beat: what an edit stores after computing in units. */
export function beatOfUnits(units: number): number {
  return units / BEAT_UNITS_PER_QUARTER;
}

/**
 * The whole tick of a beat at `ppqn`. It takes units: worked out from a sum of
 * beats, the ticks of two places that touch can be one apart.
 */
export function tickOfBeatUnits(units: number, ppqn: number): number {
  return Math.round((units * ppqn) / BEAT_UNITS_PER_QUARTER);
}

/** Why `beat` is not a place in a song, or `null` when it is one: a number from 0, below `BEAT_LIMIT`. */
export function beatProblem(beat: unknown): string | null {
  return typeof beat === 'number' && beat >= 0 && beatUnits(beat) < beatUnits(BEAT_LIMIT)
    ? null
    : `a beat must be a number of 0 or more and less than 2^32, got ${shownValue(beat)}`;
}
