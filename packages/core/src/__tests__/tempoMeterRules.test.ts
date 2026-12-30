import { describe, it, expect } from 'vitest';
import {
  isValidPpqn,
  isValidTempo,
  meterProblem,
  meterEntriesProblem,
  ppqnProblem,
  tempoProblem,
} from '../utils/tempoMeterRules';

describe('isValidTempo', () => {
  it('accepts 1 to 1000, a fraction included', () => {
    for (const bpm of [1, 120, 300.25, 1000]) expect(isValidTempo(bpm)).toBe(true);
  });

  it('refuses anything else, which `tempoProblem` names', () => {
    for (const bpm of [
      0.999,
      1000.001,
      0,
      -0,
      -120,
      NaN,
      Infinity,
      -Infinity,
      '120',
      null,
      undefined,
      {},
    ]) {
      expect(isValidTempo(bpm)).toBe(false);
      expect(tempoProblem(bpm)).toMatch(/^bpm must be a number from 1 to 1000, got /);
    }
    expect(tempoProblem(1000)).toBeNull();
    expect(tempoProblem('120')).toContain('the string "120"');
  });
});

const VALID_PPQNS = [1, 2, 192, 960, 1000, Number.MAX_SAFE_INTEGER];
const INVALID_PPQNS: unknown[] = [
  0,
  -0,
  -1,
  -960,
  1.5,
  960.0001,
  2 ** 53,
  2 ** 60,
  NaN,
  Infinity,
  -Infinity,
  '960',
  null,
  undefined,
  {},
];

describe('isValidPpqn', () => {
  it('accepts a whole number from 1 to 2^53 - 1', () => {
    for (const ppqn of VALID_PPQNS) expect(isValidPpqn(ppqn)).toBe(true);
  });

  it('refuses anything else', () => {
    for (const ppqn of INVALID_PPQNS) expect(isValidPpqn(ppqn)).toBe(false);
  });
});

describe('isValidTempo and isValidPpqn are booleans, not type guards', () => {
  it('leaves a number a number where the check is false (checked by the package typecheck)', () => {
    const describeTempo = (bpm: number) =>
      isValidTempo(bpm) ? 'ok' : `bad tempo: ${bpm.toFixed(1)}`;
    const describePpqn = (ppqn: number) =>
      isValidPpqn(ppqn) ? 'ok' : `bad ppqn: ${ppqn.toFixed(1)}`;
    expect(describeTempo(0)).toBe('bad tempo: 0.0');
    expect(describeTempo(120)).toBe('ok');
    expect(describePpqn(1.5)).toBe('bad ppqn: 1.5');
    expect(describePpqn(960)).toBe('ok');
  });
});

describe('ppqnProblem', () => {
  it('is null for a ppqn isValidPpqn accepts', () => {
    for (const ppqn of VALID_PPQNS) expect(ppqnProblem(ppqn)).toBeNull();
  });

  it('names the rule and the value for anything else', () => {
    expect(ppqnProblem(1.5)).toBe('ppqn must be a whole number from 1 to 2^53 - 1, got 1.5');
    expect(ppqnProblem(2 ** 53)).toBe(
      'ppqn must be a whole number from 1 to 2^53 - 1, got 9007199254740992'
    );
    expect(ppqnProblem('960')).toBe(
      'ppqn must be a whole number from 1 to 2^53 - 1, got the string "960"'
    );
    expect(ppqnProblem(undefined)).toBe(
      'ppqn must be a whole number from 1 to 2^53 - 1, got undefined'
    );
    expect(ppqnProblem({})).toBe(
      'ppqn must be a whole number from 1 to 2^53 - 1, got a value of type object'
    );
  });

  it('agrees with isValidPpqn, and is the first check of meterProblem and meterEntriesProblem', () => {
    const entries = [{ tick: 0, numerator: 4, denominator: 4 }];
    for (const ppqn of [...VALID_PPQNS, ...INVALID_PPQNS]) {
      const problem = ppqnProblem(ppqn);
      expect(problem === null).toBe(isValidPpqn(ppqn));
      // A ppqn refused is named before a bad meter or a bad list.
      if (problem !== null) {
        expect(meterProblem(0, 3, ppqn as number)).toBe(problem);
        expect(meterEntriesProblem(entries, ppqn as number)).toBe(problem);
      }
    }
  });
});

describe('meterProblem', () => {
  it('accepts whole numerators 1-32 over powers of 2 up to 32', () => {
    for (const [n, d] of [
      [4, 4],
      [1, 1],
      [32, 32],
      [7, 8],
      [6, 8],
      [5, 16],
      [3, 2],
    ]) {
      expect(meterProblem(n, d, 960)).toBeNull();
    }
  });

  it('refuses a numerator that is not a whole number from 1 to 32', () => {
    for (const n of [0, -1, 1.5, 33, NaN, Infinity, '4', null, undefined]) {
      expect(meterProblem(n, 4, 960)).toMatch(/numerator must be a whole number from 1 to 32/);
    }
  });

  it('refuses a denominator that is not a power of 2 from 1 to 32', () => {
    for (const d of [0, -4, 3, 6, 12, 64, 2.5, NaN, Infinity, '4', null, undefined]) {
      expect(meterProblem(4, d, 960)).toMatch(/denominator must be a power of 2 from 1 to 32/);
    }
  });

  it('refuses a meter whose beat is not a whole number of ticks at the ppqn', () => {
    // ppqn 4: a 32nd note is 4 * 4 / 32 = 0.5 ticks.
    expect(meterProblem(4, 32, 4)).toMatch(/ppqn 4 .* denominator 32/);
    expect(meterProblem(4, 16, 4)).toBeNull();
    expect(meterProblem(4, 4, 1)).toBeNull();
    expect(meterProblem(4, 8, 1)).toMatch(/ppqn 1/);
  });

  it('names the value it refuses, with its type when it is not a number', () => {
    expect(meterProblem(1.5, 4, 960)).toContain('1.5');
    expect(meterProblem(4, 6, 960)).toContain('6');
    expect(meterProblem('4', 4, 960)).toContain('the string "4"');
    expect(meterProblem(new Number(4), 4, 960)).toContain('a value of type object');
    expect(meterProblem(4, null, 960)).toContain('got null');
    expect(meterProblem(4, '4', 960)).toContain('got the string "4"');
    expect(meterEntriesProblem([{ tick: '0', numerator: 4, denominator: 4 }], 960)).toContain(
      'got the string "0"'
    );
  });

  it('refuses a ppqn that is not a whole number from 1 to 2^53 - 1', () => {
    for (const ppqn of [0, -960, 0.5, NaN, Infinity, 2 ** 53]) {
      expect(meterProblem(4, 4, ppqn)).toMatch(/ppqn must be a whole number from 1 to 2\^53 - 1/);
    }
    expect(meterProblem(4, 4, 1)).toBeNull();
  });
});

describe('meterEntriesProblem', () => {
  const ppqn = 960;
  const bar44 = 4 * ppqn;
  const bar78 = 7 * (ppqn / 2);

  it('accepts a list that starts at tick 0, increases, and changes only on bar lines', () => {
    expect(meterEntriesProblem([{ tick: 0, numerator: 4, denominator: 4 }], ppqn)).toBeNull();
    expect(
      meterEntriesProblem(
        [
          { tick: 0, numerator: 4, denominator: 4 },
          { tick: 2 * bar44, numerator: 7, denominator: 8 },
          { tick: 2 * bar44 + 3 * bar78, numerator: 3, denominator: 4 },
        ],
        ppqn
      )
    ).toBeNull();
  });

  it('refuses a value that is not a non-empty array', () => {
    for (const value of [[], null, undefined, 'x', {}, 4]) {
      expect(meterEntriesProblem(value, ppqn)).toMatch(/at least one entry/);
    }
  });

  it('refuses an entry that is not an object', () => {
    expect(meterEntriesProblem([null], ppqn)).toMatch(/entry 0 is not/);
    expect(meterEntriesProblem([{ tick: 0, numerator: 4, denominator: 4 }, 'x'], ppqn)).toMatch(
      /entry 1 is not/
    );
  });

  it('refuses a list whose first entry is not at tick 0', () => {
    expect(meterEntriesProblem([{ tick: bar44, numerator: 4, denominator: 4 }], ppqn)).toMatch(
      /first entry must be at tick 0/
    );
  });

  it('refuses an entry whose meter fails the meter rule, naming it', () => {
    const problem = meterEntriesProblem(
      [
        { tick: 0, numerator: 4, denominator: 4 },
        { tick: bar44, numerator: 4, denominator: 0 },
      ],
      ppqn
    );
    expect(problem).toMatch(/entry 1/);
    expect(problem).toMatch(/denominator/);
  });

  it('refuses ticks that do not strictly increase', () => {
    const sameTick = [
      { tick: 0, numerator: 4, denominator: 4 },
      { tick: bar44, numerator: 3, denominator: 4 },
      { tick: bar44, numerator: 5, denominator: 4 },
    ];
    expect(meterEntriesProblem(sameTick, ppqn)).toMatch(/entry 2 .* after entry 1/);
    const unsorted = [
      { tick: 0, numerator: 4, denominator: 4 },
      { tick: 2 * bar44, numerator: 3, denominator: 4 },
      { tick: bar44, numerator: 5, denominator: 4 },
    ];
    expect(meterEntriesProblem(unsorted, ppqn)).toMatch(/entry 2 .* after entry 1/);
  });

  it('refuses a tick that is not a whole number from 0 to 2^53 - 1', () => {
    for (const tick of [NaN, Infinity, '3840', undefined, 3840.5, -3840, 3840 * 2 ** 50]) {
      expect(
        meterEntriesProblem(
          [
            { tick: 0, numerator: 4, denominator: 4 },
            { tick, numerator: 3, denominator: 4 },
          ],
          ppqn
        )
      ).toMatch(/entry 1: tick must be a whole number/);
    }
  });

  it('refuses an entry that is not on a bar line of the meter before it', () => {
    const problem = meterEntriesProblem(
      [
        { tick: 0, numerator: 4, denominator: 4 },
        { tick: bar44 + ppqn, numerator: 3, denominator: 4 },
      ],
      ppqn
    );
    expect(problem).toMatch(/entry 1 .* not on a bar line/);
    expect(problem).toContain(String(bar44 + ppqn));
  });

  it('names a ppqn that is not a whole number from 1 to 2^53 - 1, not an entry', () => {
    for (const ppqn of [0, 2 ** 53]) {
      expect(meterEntriesProblem([{ tick: 0, numerator: 4, denominator: 4 }], ppqn)).toBe(
        `ppqn must be a whole number from 1 to 2^53 - 1, got ${ppqn}`
      );
    }
  });

  it('judges bar lines at the ppqn it is given', () => {
    // 3840 is one bar of 4/4 at 960 PPQN and two at 480; at 1000 a bar is 4000 ticks.
    const entries = [
      { tick: 0, numerator: 4, denominator: 4 },
      { tick: 3840, numerator: 7, denominator: 8 },
    ];
    expect(meterEntriesProblem(entries, 960)).toBeNull();
    expect(meterEntriesProblem(entries, 480)).toBeNull();
    expect(meterEntriesProblem(entries, 1000)).toMatch(/not on a bar line/);
  });
});
