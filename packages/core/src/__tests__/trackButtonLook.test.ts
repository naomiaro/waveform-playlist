import { describe, it, expect } from 'vitest';
import { DEFAULT_WAVE_HEIGHT } from '../drawnSizes';
import {
  trackSliderMinHeights,
  UNAVAILABLE_TRACK_BUTTON_SHARE,
  UNAVAILABLE_TRANSPORT_BUTTON_SHARE,
  TOGGLE_FOCUS_RING_OFFSET,
  MIN_TARGET_SIZE,
  FOCUS_RING_WIDTH,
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

  it('a focus ring is 3 px wide, and an inset one is whole inside the control', () => {
    expect(FOCUS_RING_WIDTH).toBe(3);
    expect(INSET_FOCUS_RING_OFFSET).toBe(-3);
  });
});

describe('trackSliderMinHeights', () => {
  it('a name row and a button row need a track of 74 px for the volume and 98 px for the pan slider', () => {
    expect(trackSliderMinHeights(2 * MIN_TARGET_SIZE)).toEqual({ volume: 74, pan: 98 });
  });

  it('follows the height of the other rows', () => {
    expect(trackSliderMinHeights(80)).toEqual({ volume: 106, pan: 130 });
  });

  it('the default row has room for both sliders', () => {
    const { pan } = trackSliderMinHeights(2 * MIN_TARGET_SIZE);
    expect(DEFAULT_WAVE_HEIGHT).toBeGreaterThanOrEqual(pan);
  });
});
