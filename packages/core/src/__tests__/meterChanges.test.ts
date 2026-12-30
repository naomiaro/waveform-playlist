import { describe, expect, it } from 'vitest';
import { beatOfUnits } from '../beatTime';
import { barStartUnits, meterChangesProblem } from '../meterChanges';

const at = (beat: number, numerator: number, denominator: number) => ({
  beat,
  numerator,
  denominator,
});

describe('meterChangesProblem', () => {
  it('takes lists whose changes are on bar lines, also of 7/8 and 5/32', () => {
    expect(meterChangesProblem([at(0, 4, 4)])).toBeNull();
    expect(meterChangesProblem([at(0, 7, 8), at(7, 3, 4), at(13, 5, 32)])).toBeNull();
    expect(meterChangesProblem([at(0, 5, 32), at(0.625, 4, 4)])).toBeNull();
    // On the unit of beat 0.
    expect(meterChangesProblem([at(1e-7, 4, 4)])).toBeNull();
  });

  it.each([
    [[], 'needs at least one entry'],
    [null, 'needs at least one entry'],
    [[at(4, 4, 4)], 'the first entry must be at beat 0, got 4'],
    [[at(0, 4, 4), null], 'entry 1 is not a time signature'],
    [new Array(1), 'entry 0 is not a time signature'],
    [[at(0, 4, 4), at(3, 3, 4)], 'entry 1 (beat 3) is not on a bar line of the 4/4 before it'],
    [[at(0, 7, 8), at(4, 3, 4)], '(a bar is 3.5 beats)'],
    [[at(0, 4, 4), at(0, 3, 4)], 'must come after entry 0'],
    [[at(0, 4, 4), at(1e-7, 3, 4)], 'must come after entry 0'],
    [[at(0, 4, 3)], 'denominator must be a power of 2'],
    [[at(0, 33, 4)], 'numerator must be a whole number'],
    [[at(-4, 4, 4)], 'a beat must be a number of 0 or more'],
    [[{ tick: 0, numerator: 4, denominator: 4 }], 'a beat must be a number'],
  ] as [unknown, string][])('refuses %j', (list, message) => {
    expect(meterChangesProblem(list)).toContain(message);
  });
});

describe('barStartUnits', () => {
  it('counts through every time signature', () => {
    const meters = [at(0, 4, 4), at(8, 6, 8), at(14, 7, 8)];
    const starts = [0, 1, 2, 3, 4, 5].map((bar) => beatOfUnits(barStartUnits(bar, meters)));
    expect(starts).toEqual([0, 4, 8, 11, 14, 17.5]);
  });

  it('counts in 4/4 without any', () => {
    expect(beatOfUnits(barStartUnits(3, []))).toBe(12);
  });
});
