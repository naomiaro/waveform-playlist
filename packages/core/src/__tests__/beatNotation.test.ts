import { describe, expect, it } from 'vitest';
import { notationToBeats, positionToBeat } from '../beatNotation';

describe('notationToBeats', () => {
  it.each([
    ['2n', 2],
    ['4n', 1],
    ['8n', 0.5],
    ['16n', 0.25],
    ['4n.', 1.5],
    ['8n.', 0.75],
    ['1t', 8 / 3],
    ['4t', 2 / 3],
    ['8t', 1 / 3],
    ['5n', 0.8],
    [' 8N. ', 0.75],
    ['8T', 1 / 3],
  ])('reads %j', (text, beats) => {
    expect(notationToBeats(text)).toBe(beats);
  });

  it.each(['1n', '1n.', '1N'])('refuses %j, a bar in Tone.js', (text) => {
    expect(() => notationToBeats(text)).toThrow(/is a bar in Tone\.js.*Write 4/);
  });

  it.each([
    '0n',
    '0t',
    '1m',
    '192i',
    '+4n',
    '@1m',
    '1.5',
    '8.',
    '8t.',
    '8nt',
    '2:1:0',
    '',
    'n',
    4,
    null,
  ])('refuses %j', (text) => {
    expect(() => notationToBeats(text as string)).toThrow(/expected a note such as/);
  });
});

describe('positionToBeat', () => {
  const inMeter = (numerator: number, denominator: number) => ({
    meters: [{ beat: 0, numerator, denominator }],
  });

  it('counts bars from 0, in 4/4 when the song has no time signature', () => {
    expect(['0:0:0', '1:0:0', '2:1:0'].map((p) => positionToBeat(p, { meters: [] }))).toEqual([
      0, 4, 9,
    ]);
  });

  it('counts the middle field in quarter notes in every time signature', () => {
    expect(positionToBeat('2:1:0', inMeter(6, 8))).toBe(7);
    expect(positionToBeat('2:1:0', inMeter(7, 8))).toBe(8);
    expect(positionToBeat('1:0:0', inMeter(3, 4))).toBe(3);
  });

  it('takes fractions, a place past the bar, and no sixteenths', () => {
    const song = inMeter(4, 4);
    expect(positionToBeat('1:2:3.5', song)).toBe(6.875);
    expect(positionToBeat('0:7:0', song)).toBe(7);
    expect(positionToBeat('1:2', song)).toBe(6);
  });

  it('goes through a change of time signature', () => {
    const meters = [
      { beat: 0, numerator: 4, denominator: 4 },
      { beat: 8, numerator: 3, denominator: 4 },
    ];
    expect(['1:0', '2:0', '4:1:2'].map((p) => positionToBeat(p, { meters }))).toEqual([4, 8, 15.5]);
  });

  it.each(['1.5:0:0', '-1:0:0', '2:1:0:0', '1:2:', '2', '4n', '', 4, undefined])(
    'refuses %j',
    (text) => {
      expect(() => positionToBeat(text as string, { meters: [] })).toThrow(
        /expected 'bars:quarters:sixteenths'/
      );
    }
  );

  it('refuses a place past the last beat, and time signatures that are no list', () => {
    expect(() => positionToBeat('9999999999:0:0', { meters: [] })).toThrow(/less than 2\^32/);
    const meters = [{ beat: 2, numerator: 4, denominator: 4 }];
    expect(() => positionToBeat('1:0:0', { meters })).toThrow(/first entry must be at beat 0/);
    for (const none of [undefined, null, {}, { meters: null }, { meters: 'x' }]) {
      expect(() => positionToBeat('1:0:0', none as never)).toThrow(
        /^positionToBeat: a list of time signatures needs/
      );
    }
  });
});
