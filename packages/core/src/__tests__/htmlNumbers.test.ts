import { describe, expect, it } from 'vitest';
import {
  numberUnder,
  parseHtmlFloat,
  parseHtmlInteger,
  parseStrictFloat,
  parseStrictInteger,
} from '../htmlNumbers';
import { WHOLE_PIXELS_RULE } from '../drawnSizes';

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
    // A dot with no digit after it may be followed by an exponent (the spec's
    // fraction step; Chromium's meter.low agrees, a reviewer's run on #986).
    ['1.e5', 100000],
    ['1.E2', 100],
    [' 9.e1', 90],
  ])('%j is %s', (text, value) => {
    expect(parseHtmlFloat(text)).toBe(value);
  });

  it('only ASCII whitespace is skipped (not \\v or a no-break space)', () => {
    expect(parseHtmlFloat('\v5')).toBeNull();
    expect(parseHtmlFloat('\u00a05')).toBeNull();
    expect(parseHtmlInteger('\v5')).toBeNull();
    expect(parseHtmlInteger('\u00a05')).toBeNull();
    expect(parseHtmlFloat('\t\n\f\r 5')).toBe(5);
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

  it('gives 0 for -0, as the spec conversion does', () => {
    const any = { kind: 'float', isValid: () => true } as const;
    expect(Object.is(numberUnder('-0', any), 0)).toBe(true);
    expect(Object.is(numberUnder(-0, any), 0)).toBe(true);
  });

  it('whole pixels stop at 2147483647, as <canvas height> does', () => {
    expect(numberUnder('2147483647', WHOLE_PIXELS_RULE)).toBe(2147483647);
    expect(numberUnder('2147483648', WHOLE_PIXELS_RULE)).toBeNull();
    expect(numberUnder('0', WHOLE_PIXELS_RULE)).toBeNull();
  });

  it('gives null for what the rule does not take, NaN and anything that is not a number or text', () => {
    expect(numberUnder('-5', positive)).toBeNull();
    expect(numberUnder(NaN, positive)).toBeNull();
    expect(numberUnder(Infinity, positive)).toBeNull();
    expect(numberUnder(true, positive)).toBeNull();
    expect(numberUnder({}, positive)).toBeNull();
  });
});
