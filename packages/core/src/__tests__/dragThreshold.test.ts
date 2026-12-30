import { describe, expect, it } from 'vitest';
import { DRAG_THRESHOLD, isPastDragThreshold } from '../dragThreshold';

describe('isPastDragThreshold', () => {
  it.each([
    [0, false],
    [DRAG_THRESHOLD, false],
    [-DRAG_THRESHOLD, false],
    [DRAG_THRESHOLD + 0.5, true],
    [-DRAG_THRESHOLD - 0.5, true],
    [NaN, false],
  ])('a press that moved %s px: %s', (delta, expected) => {
    expect(isPastDragThreshold(delta)).toBe(expected);
  });
});
