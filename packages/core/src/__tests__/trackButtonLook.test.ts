import { describe, it, expect } from 'vitest';
import {
  UNAVAILABLE_TRACK_BUTTON_SHARE,
  UNAVAILABLE_TRANSPORT_BUTTON_SHARE,
  TOGGLE_FOCUS_RING_OFFSET,
} from '../index';

describe('track button look', () => {
  it('an unavailable track button keeps 30 % of its colours', () => {
    expect(UNAVAILABLE_TRACK_BUTTON_SHARE).toBe(30);
  });

  it('an unavailable transport button keeps 40 % of its colours', () => {
    expect(UNAVAILABLE_TRANSPORT_BUTTON_SHARE).toBe(40);
  });

  it("a toggle's focus ring is 2 px outside it", () => {
    expect(TOGGLE_FOCUS_RING_OFFSET).toBe(2);
  });
});
