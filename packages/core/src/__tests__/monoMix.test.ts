import { describe, it, expect } from 'vitest';
import { mixPeaksToMono } from '../monoMix';

describe('mixPeaksToMono (#1281)', () => {
  it('averages the min and the max of every channel, pixel by pixel', () => {
    const left = new Int16Array([-100, 100, -50, 50]);
    const right = new Int16Array([-300, 300, -150, 150]);
    expect([...mixPeaksToMono([left, right], 16)]).toEqual([-200, 200, -100, 100]);
  });

  it('gives an array of the bits asked for', () => {
    const mixed = mixPeaksToMono([new Int8Array([-10, 10]), new Int8Array([-30, 30])], 8);
    expect(mixed).toBeInstanceOf(Int8Array);
    expect([...mixed]).toEqual([-20, 20]);
    expect(mixPeaksToMono([new Int16Array(2), new Int16Array(2)], 16)).toBeInstanceOf(Int16Array);
  });

  it('drops the fraction of the mean, as a typed array stores it', () => {
    const mixed = mixPeaksToMono([new Int16Array([-1, 1]), new Int16Array([-2, 2])], 16);
    expect([...mixed]).toEqual([-1, 1]);
  });

  it('copies one channel, and is as long as the first channel', () => {
    const only = new Int16Array([-5, 5]);
    const mixed = mixPeaksToMono([only], 16);
    expect(mixed).not.toBe(only);
    expect([...mixed]).toEqual([-5, 5]);
    expect(mixPeaksToMono([new Int16Array(4), new Int16Array(4)], 16)).toHaveLength(4);
  });

  it('gives an empty array for no channels', () => {
    expect(mixPeaksToMono([], 16)).toEqual(new Int16Array(0));
  });
});
