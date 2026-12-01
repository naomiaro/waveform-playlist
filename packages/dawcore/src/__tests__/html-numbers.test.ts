import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  parseHtmlInteger,
  parseHtmlFloat,
  parseStrictInteger,
  parseStrictFloat,
  numberUnder,
  drawnNumber,
  requestedNumber,
  type DrawnNumberSpec,
  type DataNumberSpec,
} from '../utils/html-numbers';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('parseHtmlInteger (HTML integer rules, as <canvas height>)', () => {
  // Chromium, 2026-11-30 (#975): "40px" 40, "12.5" 12, "1e2" 1, "4e1" 4, "0x20" 0, " +40" 40.
  it.each([
    ['40px', 40],
    ['12.5', 12],
    ['1e2', 1],
    ['4e1', 4],
    ['0x20', 0],
    [' +40', 40],
    ['-5', -5],
    ['abc', null],
    ['', null],
    ['-', null],
  ])('%j is %s', (text, value) => {
    expect(parseHtmlInteger(text)).toBe(value);
  });
});

describe('parseHtmlFloat (HTML float rules, as <meter value>)', () => {
  // <meter value> in Chromium 158, 2026-11-30: "abc" none, "-5" -5, "" none,
  // "40px" 40, "12.5" 12.5, "1e2" 100, " 5" 5, "+5" 5, ".5" 0.5, "0x20" 0, "5." 5.
  it.each([
    ['abc', null],
    ['-5', -5],
    ['', null],
    ['40px', 40],
    ['12.5', 12.5],
    ['1e2', 100],
    [' 5', 5],
    ['+5', 5],
    ['.5', 0.5],
    ['0x20', 0],
    ['5.', 5],
    ['-.5', -0.5],
    ['1e', 1],
    ['2.5e-1x', 0.25],
    ['.', null],
  ])('%j is %s', (text, value) => {
    expect(parseHtmlFloat(text)).toBe(value);
  });

  it('a number too large for a double is none', () => {
    expect(parseHtmlFloat('1e400')).toBeNull();
  });
});

describe('parseStrictFloat (a valid floating-point number, as <input type=range value>)', () => {
  // <input type=range> in Chromium 158, 2026-11-30: "-5", "1e2", ".5" taken;
  // "40px", " 5", "+5", "5.", "0x20", "abc", "" fall back to its default.
  it.each([
    ['-5', -5],
    ['1e2', 100],
    ['.5', 0.5],
    ['12.5', 12.5],
    ['1e+2', 100],
    ['2.5E-1', 0.25],
    ['40px', null],
    [' 5', null],
    ['+5', null],
    ['5.', null],
    ['0x20', null],
    ['12o', null],
    ['2,5', null],
    ['abc', null],
    ['', null],
    ['1e400', null],
  ])('%j is %s', (text, value) => {
    expect(parseStrictFloat(text)).toBe(value);
  });
});

describe('parseStrictInteger (a valid integer)', () => {
  it.each([
    ['480', 480],
    ['-5', -5],
    ['480.5', null],
    ['1e2', null],
    [' 4', null],
    ['+4', null],
    ['4x', null],
    ['', null],
  ])('%j is %s', (text, value) => {
    expect(parseStrictInteger(text)).toBe(value);
  });
});

describe('numberUnder', () => {
  const positive = { kind: 'float', isValid: (n: number) => n > 0 } as const;
  const whole = { kind: 'integer', isValid: (n: number) => n >= 0 } as const;

  it('reads a string by the rule and a finite number as it is', () => {
    expect(numberUnder('40px', positive)).toBe(40);
    expect(numberUnder(2.5, positive)).toBe(2.5);
  });

  it('cuts a number to whole for an integer rule (as a native unsigned long property)', () => {
    expect(numberUnder(12.9, whole)).toBe(12);
    expect(numberUnder('12.9', whole)).toBe(12);
    expect(Object.is(numberUnder(-0.5, whole), 0)).toBe(true);
  });

  it('a strict rule takes only text that is all a number, and only whole numbers for an integer', () => {
    const strictFloat = { kind: 'float', strict: true, isValid: (n: number) => n >= 0 } as const;
    const strictWhole = { kind: 'integer', strict: true, isValid: (n: number) => n >= 0 } as const;
    expect(numberUnder('12o', strictFloat)).toBeNull();
    expect(numberUnder('12.5', strictFloat)).toBe(12.5);
    expect(numberUnder('480.5', strictWhole)).toBeNull();
    expect(numberUnder(12.5, strictWhole)).toBeNull();
    expect(numberUnder(12, strictWhole)).toBe(12);
  });

  it('gives null for what the rule does not take, NaN and anything that is not a number or text', () => {
    expect(numberUnder('-5', positive)).toBeNull();
    expect(numberUnder(NaN, positive)).toBeNull();
    expect(numberUnder(Infinity, positive)).toBeNull();
    expect(numberUnder(true, positive)).toBeNull();
    expect(numberUnder({}, positive)).toBeNull();
  });
});

describe('drawnNumber: the native rule (draw the default)', () => {
  const spec: DrawnNumberSpec = {
    element: 'daw-x',
    attribute: 'wave-height',
    fallback: 128,
    rule: { kind: 'integer', isValid: (n) => n >= 1 },
  };

  it('gives the number a valid value means, without a warning', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(drawnNumber('40px', spec)).toBe(40);
    expect(warn).not.toHaveBeenCalled();
  });

  it('gives the default for no value, without a warning', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(drawnNumber(null, spec)).toBe(128);
    expect(drawnNumber(undefined, spec)).toBe(128);
    expect(warn).not.toHaveBeenCalled();
  });

  it('gives the default for an invalid value, with a warning naming the element, the attribute and the text', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(drawnNumber('abc', spec)).toBe(128);
    expect(drawnNumber(0, spec)).toBe(128);
    expect(warn).toHaveBeenCalledTimes(2);
    expect(warn.mock.calls[0][0]).toBe(
      '[dawcore] <daw-x> wave-height "abc" is invalid — 128 is used'
    );
  });
});

describe('requestedNumber: refused with a warning (data values)', () => {
  const spec: DataNumberSpec = {
    element: 'daw-x',
    attribute: 'start',
    fallback: 0,
    rule: { kind: 'float', isValid: (n) => n >= 0 },
  };

  it('gives the number a valid value means', () => {
    expect(requestedNumber('12.5', spec)).toBe(12.5);
  });

  it('gives the default for no value (the attribute removed)', () => {
    expect(requestedNumber(null, spec)).toBe(0);
    expect(requestedNumber(null, { ...spec, fallback: null })).toBeNull();
  });

  it('gives undefined for an invalid value, with a warning', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(requestedNumber('abc', spec)).toBeUndefined();
    expect(requestedNumber(NaN, spec)).toBeUndefined();
    expect(warn.mock.calls.map((c) => c[0])).toEqual([
      '[dawcore] <daw-x> start "abc" is invalid — ignored',
      '[dawcore] <daw-x> start NaN is invalid — ignored',
    ]);
  });
});
