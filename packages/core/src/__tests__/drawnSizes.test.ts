import { describe, expect, it } from 'vitest';
import {
  DEFAULT_ANNOTATION_LANE_HEIGHT,
  DEFAULT_BAR_GAP,
  DEFAULT_BAR_WIDTH,
  DEFAULT_TIMESCALE_HEIGHT,
  DEFAULT_WAVE_HEIGHT,
  MAX_PIXELS,
  drawnPixels,
  isValidBarGap,
  isValidBarWidth,
} from '../drawnSizes';

describe('the defaults both editors draw with', () => {
  it('are 80, 1, 0, 32 and 30', () => {
    expect(DEFAULT_WAVE_HEIGHT).toBe(80);
    expect(DEFAULT_BAR_WIDTH).toBe(1);
    expect(DEFAULT_BAR_GAP).toBe(0);
    expect(DEFAULT_ANNOTATION_LANE_HEIGHT).toBe(32);
    expect(DEFAULT_TIMESCALE_HEIGHT).toBe(30);
  });
});

describe('drawnPixels', () => {
  it('takes whole pixels from 1 to MAX_PIXELS', () => {
    expect(drawnPixels(1)).toBe(1);
    expect(drawnPixels(80)).toBe(80);
    expect(drawnPixels(MAX_PIXELS)).toBe(MAX_PIXELS);
    expect(MAX_PIXELS).toBe(2147483647);
  });

  it('cuts a fraction to whole pixels, as a native unsigned long property does', () => {
    expect(drawnPixels(80.9)).toBe(80);
    expect(drawnPixels(1.5)).toBe(1);
  });

  it('refuses what cannot be drawn: below 1 once cut, above MAX_PIXELS, not finite', () => {
    for (const value of [0, 0.5, 0.99, -0, -1, -80, MAX_PIXELS + 1, Infinity, -Infinity, NaN]) {
      expect(drawnPixels(value)).toBeNull();
    }
  });
});

describe('isValidBarWidth', () => {
  it('takes a finite number above 0, fractions included', () => {
    for (const value of [0.5, 1, 3, 1000]) expect(isValidBarWidth(value)).toBe(true);
  });

  it('refuses 0, a negative, and a number that is not finite', () => {
    for (const value of [0, -0, -1, Infinity, -Infinity, NaN]) {
      expect(isValidBarWidth(value)).toBe(false);
    }
  });
});

describe('isValidBarGap', () => {
  it('takes a finite number of 0 or more, fractions included', () => {
    for (const value of [0, -0, 0.5, 1, 20]) expect(isValidBarGap(value)).toBe(true);
  });

  it('refuses a negative gap (the bars would overlap) and a number that is not finite', () => {
    for (const value of [-0.5, -1.5, -1, Infinity, -Infinity, NaN]) {
      expect(isValidBarGap(value)).toBe(false);
    }
  });
});
