import { describe, it, expect } from 'vitest';
import {
  SNAP_TO_VALUES,
  isSnapTo,
  isMusicalSnap,
  isTimeSnap,
  snapsInTicks,
} from '../utils/snapValues';

describe('snap values', () => {
  it('lists the 22 values once, frozen', () => {
    expect(SNAP_TO_VALUES).toHaveLength(22);
    expect(new Set(SNAP_TO_VALUES).size).toBe(22);
    expect(Object.isFrozen(SNAP_TO_VALUES)).toBe(true);
  });

  it('isSnapTo accepts listed values only', () => {
    expect(isSnapTo('centisecond')).toBe(true);
    expect(isSnapTo('1/64T')).toBe(true);
    for (const value of ['1/256', 'seconds', true, false, null, undefined, 3, {}]) {
      expect(isSnapTo(value)).toBe(false);
    }
  });

  it('tells musical from time values', () => {
    expect(isMusicalSnap('bar')).toBe(true);
    expect(isMusicalSnap('1/64T')).toBe(true);
    expect(isMusicalSnap('smart')).toBe(false);
    expect(isMusicalSnap('second')).toBe(false);
    expect(isTimeSnap('sample')).toBe(true);
    expect(isTimeSnap('millisecond')).toBe(true);
    expect(isTimeSnap('smart')).toBe(false);
    expect(isTimeSnap('beat')).toBe(false);
  });

  it('snapsInTicks: musical values, and smart in beats mode', () => {
    expect(snapsInTicks('bar', 'temporal')).toBe(true);
    expect(snapsInTicks('smart', 'beats')).toBe(true);
    expect(snapsInTicks('smart', 'temporal')).toBe(false);
    expect(snapsInTicks('second', 'beats')).toBe(false);
    expect(snapsInTicks('off', 'beats')).toBe(false);
  });
});
