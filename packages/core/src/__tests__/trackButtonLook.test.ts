import { describe, it, expect } from 'vitest';
import { UNAVAILABLE_TRACK_BUTTON_SHARE, PRESSED_FOCUS_RING_OFFSET } from '../index';

describe('track button look', () => {
  it('an unavailable track button keeps 30 % of its colours', () => {
    expect(UNAVAILABLE_TRACK_BUTTON_SHARE).toBe(30);
  });

  it("a pressed toggle's focus ring is 2 px outside it", () => {
    expect(PRESSED_FOCUS_RING_OFFSET).toBe(2);
  });
});
