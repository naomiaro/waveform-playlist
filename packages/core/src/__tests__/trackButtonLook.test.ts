import { describe, it, expect } from 'vitest';
import { DEFAULT_WAVE_HEIGHT } from '../drawnSizes';
import {
  trackSliderMinHeights,
  UNAVAILABLE_TRACK_BUTTON_SHARE,
  UNAVAILABLE_TRANSPORT_BUTTON_SHARE,
  TOGGLE_FOCUS_RING_OFFSET,
  MIN_TARGET_SIZE,
  INSET_FOCUS_RING_OFFSET,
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

  it('a pointer target is at least 24 px, the minimum of WCAG 2.5.8', () => {
    expect(MIN_TARGET_SIZE).toBe(24);
  });

  it('an inset focus ring is 2 px inside the control', () => {
    expect(INSET_FOCUS_RING_OFFSET).toBe(-2);
  });
});

describe('trackSliderMinHeights', () => {
  it('a name row and a button row need 72 px for the volume and 96 px for the pan slider', () => {
    expect(trackSliderMinHeights(2 * MIN_TARGET_SIZE)).toEqual({ volume: 72, pan: 96 });
  });

  it('follows the height of the other rows', () => {
    expect(trackSliderMinHeights(80)).toEqual({ volume: 104, pan: 128 });
  });

  it('the default row has room for both sliders inside a 1 px border', () => {
    const { pan } = trackSliderMinHeights(2 * MIN_TARGET_SIZE);
    expect(DEFAULT_WAVE_HEIGHT - 2).toBeGreaterThanOrEqual(pan);
  });
});
