import { describe, it, expect } from 'vitest';
import { DEFAULT_EXPORT_CHANNELS, exportChannelCount } from '../exportChannels';

describe('exportChannelCount (#942)', () => {
  it('is two channels when none are asked for; null is not given', () => {
    expect(DEFAULT_EXPORT_CHANNELS).toBe(2);
    expect(exportChannelCount(undefined)).toBe(DEFAULT_EXPORT_CHANNELS);
    expect(exportChannelCount(null)).toBe(DEFAULT_EXPORT_CHANNELS);
  });

  it('keeps 1 and 2', () => {
    expect(exportChannelCount(1)).toBe(1);
    expect(exportChannelCount(2)).toBe(2);
  });

  it.each([
    [0, '0'],
    [3, '3'],
    [1.5, '1.5'],
    [Number.NaN, 'NaN'],
    ['1', 'the string "1"'],
    [true, 'a value of type boolean'],
  ])('refuses %j and names it', (given, shown) => {
    expect(() => exportChannelCount(given)).toThrow(
      new TypeError('[waveform-playlist] export: channels must be 1 or 2, got ' + shown)
    );
  });
});
