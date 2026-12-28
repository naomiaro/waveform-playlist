/**
 * Lengths and places as Tone.js writes them, as numbers of beats. Read here,
 * without Tone.js: a song stores the number.
 */

import { beatOfUnits, beatProblem, beatUnits } from './beatTime';
import { barStartUnits, meterChangesProblem, type MeterChange } from './meterChanges';
import { shownValue } from './shownValue';

const NOTE = /^(\d+)(n\.?|t)$/i;
const POSITION = /^(\d+):(\d+(?:\.\d+)?)(?::(\d+(?:\.\d+)?))?$/;

const trimmed = (text: unknown): string => (typeof text === 'string' ? text.trim() : '');

/**
 * The length of a note, in quarter notes: `'4n'` is a quarter note (1), `'8n'`
 * an eighth (0.5), `'8n.'` a dotted eighth (0.75) and `'8t'` an eighth of a
 * triplet (1/3). A `RangeError` for anything else. `'1n'` is refused, since
 * Tone.js reads it as a bar and not as a whole note: write 4.
 */
export function notationToBeats(notation: string): number {
  const [, digits, kind = ''] = NOTE.exec(trimmed(notation)) ?? [];
  const part = Number(digits);
  if (part === 1 && kind.toLowerCase() !== 't') {
    throw new RangeError(
      `notationToBeats: ${shownValue(notation)} is a bar in Tone.js, whose length depends on the ` +
        'time signature. Write 4 for a whole note, or use positionToBeat() for a place in bars.'
    );
  }
  if (!(part >= 1) || !Number.isSafeInteger(part)) {
    throw new RangeError(
      `notationToBeats: expected a note such as '4n', '8n.' or '8t', got ${shownValue(notation)}`
    );
  }
  if (kind.toLowerCase() === 't') return 8 / (3 * part);
  return kind.endsWith('.') ? 6 / part : 4 / part;
}

/**
 * The beat of a place written `'bars:quarters:sixteenths'`, each counted from
 * 0: `'2:1:0'` is one quarter note into the third bar. The sixteenths may be
 * left out. Bars are counted through every time signature of `musicalTime`, an
 * arrangement's; the other two are quarter notes and sixteenth notes in each of
 * them, may be fractions and may run past the bar. A `RangeError` for text that
 * is no such place, and for time signatures that are no list of a song's.
 */
export function positionToBeat(
  position: string,
  musicalTime: { readonly meters: readonly MeterChange[] }
): number {
  const match = POSITION.exec(trimmed(position));
  if (!match) {
    throw new RangeError(
      `positionToBeat: expected 'bars:quarters:sixteenths' such as '2:1:0', got ${shownValue(position)}`
    );
  }
  const meters = (musicalTime as typeof musicalTime | null | undefined)?.meters ?? null;
  const metersProblem = meters?.length === 0 ? null : meterChangesProblem(meters);
  if (meters === null || metersProblem !== null) {
    throw new RangeError(`positionToBeat: ${metersProblem}`);
  }
  const [, bars, quarters, sixteenths = '0'] = match;
  const within = beatUnits(Number(quarters) + Number(sixteenths) / 4);
  const beat = beatOfUnits(barStartUnits(Number(bars), meters) + within);
  const problem = beatProblem(beat);
  if (problem !== null) throw new RangeError(`positionToBeat: ${problem}`);
  return beat;
}
