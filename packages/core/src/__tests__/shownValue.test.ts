import { describe, expect, it } from 'vitest';
import { shownValue } from '../shownValue';

describe('shownValue', () => {
  it('shows a number as itself, NaN and the infinities included', () => {
    expect(shownValue(0)).toBe('0');
    expect(shownValue(-1.5)).toBe('-1.5');
    expect(shownValue(NaN)).toBe('NaN');
    expect(shownValue(Infinity)).toBe('Infinity');
  });

  it('shows a string as a string, so one that holds a number is not read as that number', () => {
    expect(shownValue('0')).toBe('the string "0"');
    expect(shownValue('')).toBe('the string ""');
    expect(shownValue('say "hi"')).toBe('the string "say \\"hi\\""');
  });

  it('shows null and undefined as themselves', () => {
    expect(shownValue(null)).toBe('null');
    expect(shownValue(undefined)).toBe('undefined');
  });

  it('shows anything else by its type, never its contents', () => {
    expect(shownValue({})).toBe('a value of type object');
    expect(shownValue([1])).toBe('a value of type object');
    expect(shownValue(new Number(4))).toBe('a value of type object');
    expect(shownValue(true)).toBe('a value of type boolean');
    expect(shownValue(1n)).toBe('a value of type bigint');
    expect(shownValue(Symbol('x'))).toBe('a value of type symbol');
    expect(shownValue(() => 1)).toBe('a value of type function');
  });

  it('does not throw for a value String() cannot convert', () => {
    expect(shownValue(Object.create(null))).toBe('a value of type object');
  });
});
