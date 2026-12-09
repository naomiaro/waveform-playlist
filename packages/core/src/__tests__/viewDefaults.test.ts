import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SAMPLE_RATE,
  DEFAULT_SAMPLES_PER_PIXEL,
  DEFAULT_ZOOM_LEVELS,
} from '../viewDefaults';

describe('the view defaults both editors start with', () => {
  it('zoom 1024 samples per pixel, among the levels 256 to 8192, at 48000 Hz', () => {
    expect(DEFAULT_SAMPLES_PER_PIXEL).toBe(1024);
    expect(DEFAULT_ZOOM_LEVELS).toEqual([256, 512, 1024, 2048, 4096, 8192]);
    expect(DEFAULT_ZOOM_LEVELS).toContain(DEFAULT_SAMPLES_PER_PIXEL);
    expect(DEFAULT_SAMPLE_RATE).toBe(48000);
  });

  it('the levels cannot be changed by a reader', () => {
    expect(Object.isFrozen(DEFAULT_ZOOM_LEVELS)).toBe(true);
  });
});
