import { describe, it, expect } from 'vitest';
import {
  TIME_DISPLAY_FORMATS,
  isTimeDisplayFormat,
  formatDisplayTime,
  timeFormatOf,
} from '../utils/time-display-format';

describe('time-display-format', () => {
  it('exposes the three spec formats in order', () => {
    expect(TIME_DISPLAY_FORMATS).toEqual(['hh:mm:ss.sss', 'hh:mm:ss', 'seconds']);
  });

  it('isTimeDisplayFormat guards correctly', () => {
    expect(isTimeDisplayFormat('hh:mm:ss')).toBe(true);
    expect(isTimeDisplayFormat('hh:mm:ss.uuu')).toBe(false);
    expect(isTimeDisplayFormat(undefined)).toBe(false);
    expect(isTimeDisplayFormat(3)).toBe(false);
  });

  it('timeFormatOf reads the format of a target, or the default', () => {
    expect(timeFormatOf({ timeFormat: 'seconds' })).toBe('seconds');
    expect(timeFormatOf({ timeFormat: 'mm:ss' })).toBe('hh:mm:ss.sss');
    expect(timeFormatOf({})).toBe('hh:mm:ss.sss');
    expect(timeFormatOf(null)).toBe('hh:mm:ss.sss');
  });

  it('formats hh:mm:ss.sss with zero padding and milliseconds', () => {
    expect(formatDisplayTime(0, 'hh:mm:ss.sss')).toBe('00:00:00.000');
    expect(formatDisplayTime(65.5, 'hh:mm:ss.sss')).toBe('00:01:05.500');
    expect(formatDisplayTime(3661.25, 'hh:mm:ss.sss')).toBe('01:01:01.250');
  });

  it('formats hh:mm:ss without decimals', () => {
    expect(formatDisplayTime(65.5, 'hh:mm:ss')).toBe('00:01:05');
    expect(formatDisplayTime(7322, 'hh:mm:ss')).toBe('02:02:02');
  });

  it('formats seconds as a plain fixed-point number', () => {
    expect(formatDisplayTime(65.5, 'seconds')).toBe('65.500');
    expect(formatDisplayTime(0, 'seconds')).toBe('0.000');
  });

  it('does not wrap hours at 24 (long audiobooks)', () => {
    expect(formatDisplayTime(25 * 3600, 'hh:mm:ss')).toBe('25:00:00');
  });

  it('clamps NaN, Infinity, and negative input to 0', () => {
    expect(formatDisplayTime(NaN, 'hh:mm:ss.sss')).toBe('00:00:00.000');
    expect(formatDisplayTime(Infinity, 'hh:mm:ss')).toBe('00:00:00');
    expect(formatDisplayTime(-5, 'seconds')).toBe('0.000');
  });

  it('truncates instead of rounding across the minute boundary', () => {
    expect(formatDisplayTime(59.9999, 'hh:mm:ss.sss')).toBe('00:00:59.999');
    expect(formatDisplayTime(119.99999, 'hh:mm:ss.sss')).toBe('00:01:59.999');
  });

  it('does not render stored decimal values 1ms low (float truncation)', () => {
    expect(formatDisplayTime(1.001, 'hh:mm:ss.sss')).toBe('00:00:01.001');
    expect(formatDisplayTime(75.345, 'hh:mm:ss.sss')).toBe('00:01:15.345');
  });

  it('still truncates at the minute boundary after the epsilon', () => {
    expect(formatDisplayTime(59.9999, 'hh:mm:ss.sss')).toBe('00:00:59.999');
    expect(formatDisplayTime(59.99999999, 'hh:mm:ss.sss')).toBe('00:00:59.999');
  });
});
