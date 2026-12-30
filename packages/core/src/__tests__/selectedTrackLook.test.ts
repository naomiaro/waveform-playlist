import { describe, it, expect } from 'vitest';
import {
  FORCED_SELECTED_TRACK_BAR_WIDTH,
  SELECTED_TRACK_BAR_WIDTH,
  SELECTED_TRACK_LINE_WIDTH,
} from '../index';

describe('selected track look', () => {
  it('is a 4 px bar and 2 px lines, the bar 6 px in forced colours', () => {
    expect(SELECTED_TRACK_BAR_WIDTH).toBe(4);
    expect(SELECTED_TRACK_LINE_WIDTH).toBe(2);
    expect(FORCED_SELECTED_TRACK_BAR_WIDTH).toBe(6);
  });
});
