import { describe, it, expect } from 'vitest';
import { FADE_TYPES, fadeProblem, isFadeType } from '../index';

describe('FADE_TYPES', () => {
  it('lists every fade curve type, frozen', () => {
    expect([...FADE_TYPES]).toEqual(['linear', 'logarithmic', 'sCurve', 'exponential']);
    expect(Object.isFrozen(FADE_TYPES)).toBe(true);
  });
});

describe('isFadeType', () => {
  it('is true for each fade curve type', () => {
    for (const type of FADE_TYPES) expect(isFadeType(type)).toBe(true);
  });

  it('is false for any other value', () => {
    for (const value of ['bogus', '', 'Linear', 'scurve', null, undefined, 0, {}]) {
      expect(isFadeType(value)).toBe(false);
    }
  });
});

describe('fadeProblem', () => {
  it('is null for a fade not given, and for a fade a player can play', () => {
    expect(fadeProblem(undefined, 'fadeIn')).toBeNull();
    expect(fadeProblem(null, 'fadeIn')).toBeNull();
    expect(fadeProblem({ duration: 0 }, 'fadeIn')).toBeNull();
    expect(fadeProblem({ duration: 1.5, type: null }, 'fadeIn')).toBeNull();
    for (const type of FADE_TYPES) {
      expect(fadeProblem({ duration: 2, type }, 'fadeOut')).toBeNull();
    }
  });

  it('names a fade that is not an object', () => {
    expect(fadeProblem(5, 'fadeIn')).toBe(
      'fadeIn must be an object with a finite duration >= 0, got 5'
    );
    expect(fadeProblem('x', 'fadeOut')).toBe(
      'fadeOut must be an object with a finite duration >= 0, got the string "x"'
    );
  });

  it.each([
    [Number.NaN, 'NaN'],
    [-1, '-1'],
    [Number.POSITIVE_INFINITY, 'Infinity'],
    ['2', 'the string "2"'],
    [undefined, 'undefined'],
  ])('names a duration that is not a finite number of 0 or more (%j)', (duration, shown) => {
    expect(fadeProblem({ duration }, 'fadeIn')).toBe(
      `fadeIn.duration must be a finite number >= 0, got ${shown}`
    );
  });

  it('names a type that is not a fade curve type, after a usable duration', () => {
    expect(fadeProblem({ duration: 1, type: 'bogus' }, 'clip "a": fadeOut')).toBe(
      'clip "a": fadeOut.type must be one of linear, logarithmic, sCurve, exponential, got the string "bogus"'
    );
    expect(fadeProblem({ duration: -1, type: 'bogus' }, 'fadeIn')).toBe(
      'fadeIn.duration must be a finite number >= 0, got -1'
    );
  });
});
