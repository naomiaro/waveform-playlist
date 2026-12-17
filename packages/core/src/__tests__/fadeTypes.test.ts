import { describe, it, expect } from 'vitest';
import { FADE_TYPES, isFadeType } from '../index';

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
