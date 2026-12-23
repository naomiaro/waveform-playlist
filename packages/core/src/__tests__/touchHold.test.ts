import { describe, expect, it } from 'vitest';
import {
  CLIP_BOUNDARY_HANDLE_WIDTH,
  CLIP_BOUNDARY_TOUCH_HANDLE_WIDTH,
  leavesTouchHold,
  movesHeldItem,
  TOUCH_HOLD_ACTION,
  TOUCH_HOLD_DELAY,
  TOUCH_HOLD_TOLERANCE,
} from '../index';

describe('the touch hold', () => {
  it('has the numbers both editors use', () => {
    expect(TOUCH_HOLD_DELAY).toBe(250);
    expect(TOUCH_HOLD_TOLERANCE).toBe(5);
    expect(TOUCH_HOLD_ACTION).toBe('manipulation');
    expect(CLIP_BOUNDARY_HANDLE_WIDTH).toBe(8);
    expect(CLIP_BOUNDARY_TOUCH_HANDLE_WIDTH).toBe(24);
  });

  it.each([
    [0, 0, false],
    [5, 0, false],
    [0, -5, false],
    [3, 4, false],
    [5.5, 0, true],
    [0, 5.5, true],
    // The distance, not each axis on its own.
    [4, 4, true],
    [-4, -4, true],
  ])('a finger that moved by %s, %s has left it: %s', (dx, dy, expected) => {
    expect(leavesTouchHold(dx, dy)).toBe(expected);
  });

  it.each([
    [3, 3, false],
    [-3, -3, false],
    [4, 4, true],
    [-4, -4, true],
    // It drifted by 4 during the hold: one more pixel is no move, four are.
    [5, 1, false],
    [8, 4, true],
    // Back over its press.
    [-1, -5, false],
  ])('a finger %s px from its press and %s from its hold moves the item: %s', (p, h, expected) => {
    expect(movesHeldItem(p, h)).toBe(expected);
  });
});
