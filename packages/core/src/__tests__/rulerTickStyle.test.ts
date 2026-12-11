import { describe, it, expect } from 'vitest';
import { rulerTickHeight, RULER_MINOR_TICK_ALPHA } from '../utils/rulerTickStyle';

describe('rulerTickHeight', () => {
  it('draws a major tick as high as the ruler, a minor half, a minorMinor a quarter', () => {
    expect(rulerTickHeight('major', 30)).toBe(30);
    expect(rulerTickHeight('minor', 30)).toBe(15);
    expect(rulerTickHeight('minorMinor', 30)).toBe(7.5);
  });
});

describe('RULER_MINOR_TICK_ALPHA', () => {
  it('is 60 %', () => {
    expect(RULER_MINOR_TICK_ALPHA).toBe(0.6);
  });
});
