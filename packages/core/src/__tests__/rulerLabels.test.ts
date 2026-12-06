import { describe, it, expect } from 'vitest';
import { estimateLabelWidth, labelStride, resolveLabelCharWidth } from '../utils/rulerLabels';

describe('estimateLabelWidth', () => {
  it('is the character width times the length, plus 8 px', () => {
    expect(estimateLabelWidth('0:00')).toBe(36);
    expect(estimateLabelWidth('0:00', 14)).toBe(64);
    expect(estimateLabelWidth('')).toBe(8);
  });
});

describe('labelStride', () => {
  it('is the smallest power of two whose gaps reach the minimum', () => {
    expect(labelStride(100, 36)).toBe(1);
    expect(labelStride(36, 36)).toBe(1);
    expect(labelStride(10, 36)).toBe(4);
    expect(labelStride(9, 36)).toBe(4);
    expect(labelStride(8.9, 36)).toBe(8);
  });

  it('is 0 when no power of two up to 2^1023 reaches the minimum', () => {
    expect(labelStride(0, 36)).toBe(0);
    expect(labelStride(NaN, 36)).toBe(0);
    expect(labelStride(36, NaN)).toBe(0);
    expect(labelStride(1e-310, 36)).toBe(0);
  });

  it('reaches 2^1023, and never returns Infinity', () => {
    const gap = 36 / 2 ** 1023;
    expect(labelStride(gap, 36)).toBe(2 ** 1023);
    expect(labelStride(gap / 2, 36)).toBe(0);
  });
});

describe('resolveLabelCharWidth', () => {
  it('keeps a finite number above 0 and otherwise gives 7', () => {
    expect(resolveLabelCharWidth(14)).toBe(14);
    expect(resolveLabelCharWidth(0.5)).toBe(0.5);
    for (const bad of [undefined, 0, -3, NaN, Infinity]) {
      expect(resolveLabelCharWidth(bad)).toBe(7);
    }
  });
});
