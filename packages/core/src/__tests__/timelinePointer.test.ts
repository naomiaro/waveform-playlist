import { describe, it, expect } from 'vitest';
import { timelinePointerPosition } from '../index';

describe('timelinePointerPosition', () => {
  it.each([
    ['the snapped position', 90, 100, 200, 100],
    ['a line past the end', 190, 250, 200, 200],
    ['a line before the start', 10, -50, 200, 0],
    ['a snap that gives no number', 90, NaN, 200, 90],
    ['a snap that gives no number, outside', 250, Infinity, 200, 200],
  ])('%s', (_name, pointer, snapped, end, expected) => {
    expect(timelinePointerPosition(pointer, snapped, end)).toBe(expected);
  });
});
