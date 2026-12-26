import { describe, it, expect } from 'vitest';
import { parseClockTime } from '../utils/parseClockTime';
import { formatAnnotationTime } from '../annotations/formatTime';

describe('parseClockTime', () => {
  it.each([
    ['0:04.000', 4],
    ['1:23.5', 83.5],
    ['1:02:03.5', 3723.5],
    [' 90 ', 90],
    ['.5', 0.5],
  ])('reads %j as %d s', (text, seconds) => {
    expect(parseClockTime(text)).toBe(seconds);
  });

  it.each(['', 'four', '-1', '1:60', '1.5:00', '1:2:3:4', '1:', '1e3', '9'.repeat(400)])(
    'refuses %j',
    (text) => {
      expect(parseClockTime(text)).toBeNull();
    }
  );

  it('reads back what a clip shows', () => {
    for (const seconds of [0, 0.001, 59.999, 61.25, 3600, 7325.042]) {
      expect(parseClockTime(formatAnnotationTime(seconds))).toBeCloseTo(seconds, 9);
    }
  });
});
