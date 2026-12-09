import { describe, expect, it } from 'vitest';
import { isPositiveFinite } from '../positiveFinite';

describe('isPositiveFinite', () => {
  it('takes a finite number above 0, fractions included', () => {
    for (const value of [Number.MIN_VALUE, 0.5, 1, 800, Number.MAX_VALUE]) {
      expect(isPositiveFinite(value)).toBe(true);
    }
  });

  it('refuses 0, a negative, a number that is not finite, and anything that is not a number', () => {
    for (const value of [0, -0, -1, Infinity, -Infinity, NaN, '2', '', null, undefined, {}, [5]]) {
      expect(isPositiveFinite(value)).toBe(false);
    }
  });
});
