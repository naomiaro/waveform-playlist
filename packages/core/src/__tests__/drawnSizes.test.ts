import { describe, expect, it } from 'vitest';
import {
  DEFAULT_ANNOTATION_LANE_HEIGHT,
  DEFAULT_BAR_GAP,
  DEFAULT_BAR_WIDTH,
  DEFAULT_TIMESCALE_HEIGHT,
  DEFAULT_EMPTY_TRACKS_HEIGHT,
  DEFAULT_PLAYHEAD_WIDTH,
  DEFAULT_WAVE_HEIGHT,
  MAX_PIXELS,
  BAR_GAP_RULE,
  BAR_WIDTH_RULE,
  POSITIVE_RULE,
  WHOLE_PIXELS_RULE,
  WHOLE_PIXELS_OR_ZERO_RULE,
  drawnPixels,
  isValidBarGap,
  isValidBarWidth,
  DEFAULT_CLIP_HEADER_HEIGHT,
} from '../drawnSizes';
import { numberUnder } from '../htmlNumbers';
import * as core from '../index';

describe('the defaults both editors draw with', () => {
  it('are 100, 24, 1, 0, 32, 30, 200 and a 1 px playhead', () => {
    expect(DEFAULT_WAVE_HEIGHT).toBe(100);
    expect(DEFAULT_CLIP_HEADER_HEIGHT).toBe(24);
    expect(DEFAULT_BAR_WIDTH).toBe(1);
    expect(DEFAULT_BAR_GAP).toBe(0);
    expect(DEFAULT_ANNOTATION_LANE_HEIGHT).toBe(32);
    expect(DEFAULT_TIMESCALE_HEIGHT).toBe(30);
    expect(DEFAULT_EMPTY_TRACKS_HEIGHT).toBe(200);
    expect(core.DEFAULT_EMPTY_TRACKS_HEIGHT).toBe(200);
    expect(DEFAULT_PLAYHEAD_WIDTH).toBe(1);
    expect(core.DEFAULT_PLAYHEAD_WIDTH).toBe(1);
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

describe("drawnPixels reads a string by HTML's integer rules (as <canvas height>)", () => {
  it('takes the leading digits of the text', () => {
    expect(drawnPixels('40')).toBe(40);
    expect(drawnPixels('40px')).toBe(40);
    expect(drawnPixels(' 12.9')).toBe(12);
  });

  it('refuses text with no whole pixels from 1 to MAX_PIXELS, and what is neither number nor text', () => {
    for (const value of ['abc', '', '0', '-5', '2147483648', null, undefined, true, {}]) {
      expect(drawnPixels(value)).toBeNull();
    }
  });
});

describe('the rules of the drawn sizes', () => {
  it('WHOLE_PIXELS_RULE: whole pixels from 1 to MAX_PIXELS, read by the integer rules', () => {
    expect(numberUnder('40px', WHOLE_PIXELS_RULE)).toBe(40);
    expect(numberUnder(80.9, WHOLE_PIXELS_RULE)).toBe(80);
    expect(numberUnder(0.5, WHOLE_PIXELS_RULE)).toBeNull();
  });

  it('WHOLE_PIXELS_OR_ZERO_RULE: whole pixels from 0 to MAX_PIXELS, read by the integer rules', () => {
    for (const value of [0, 1, MAX_PIXELS, '0', '-0']) {
      expect(numberUnder(value, WHOLE_PIXELS_OR_ZERO_RULE)).toBe(Number(value) || 0);
    }
    expect(numberUnder('40px', WHOLE_PIXELS_OR_ZERO_RULE)).toBe(40);
    // Cut to whole pixels, as WHOLE_PIXELS_RULE cuts 80.9 to 80.
    expect(numberUnder(1.5, WHOLE_PIXELS_OR_ZERO_RULE)).toBe(1);
    expect(numberUnder(0.5, WHOLE_PIXELS_OR_ZERO_RULE)).toBe(0);
    for (const value of [-1, '-1', MAX_PIXELS + 1, String(MAX_PIXELS + 1), NaN, Infinity, 'abc']) {
      expect(numberUnder(value, WHOLE_PIXELS_OR_ZERO_RULE)).toBeNull();
    }
    expect(core.WHOLE_PIXELS_OR_ZERO_RULE).toBe(WHOLE_PIXELS_OR_ZERO_RULE);
  });

  it('POSITIVE_RULE: a number above 0, read by the float rules', () => {
    expect(numberUnder('2.5x', POSITIVE_RULE)).toBe(2.5);
    expect(numberUnder(0, POSITIVE_RULE)).toBeNull();
    expect(numberUnder('-1', POSITIVE_RULE)).toBeNull();
  });

  it('BAR_WIDTH_RULE and BAR_GAP_RULE: isValidBarWidth and isValidBarGap, read by the float rules', () => {
    expect(numberUnder('2', BAR_WIDTH_RULE)).toBe(2);
    expect(numberUnder('0', BAR_WIDTH_RULE)).toBeNull();
    expect(numberUnder('1', BAR_GAP_RULE)).toBe(1);
    expect(numberUnder('0', BAR_GAP_RULE)).toBe(0);
    expect(numberUnder('-1', BAR_GAP_RULE)).toBeNull();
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
