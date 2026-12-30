import { describe, it, expect } from 'vitest';
import { drawnChannelCount, drawnRows } from '../drawnChannels';

describe('drawnChannelCount', () => {
  it.each([
    [{ mono: false, audioChannels: 2 }, 2],
    [{ mono: false, audioChannels: 1 }, 1],
    [{ mono: false, peaksChannels: 2 }, 2],
    [{ mono: false, audioChannels: 2, peaksChannels: 2 }, 2],
    [{ mono: false, audioChannels: 2, peaksChannels: 1 }, 1],
    [{ mono: false, audioChannels: 1, peaksChannels: 2 }, 1],
    [{ mono: true, audioChannels: 2, peaksChannels: 2 }, 1],
    [{ mono: false }, 1],
  ])('%o is drawn with %i', (channels, count) => {
    expect(drawnChannelCount(channels)).toBe(count);
  });
});

describe('drawnRows', () => {
  it('gives a row per drawn channel, empty for one whose peaks are not there', () => {
    const left = new Int16Array([1, 2]);
    expect(drawnRows(2, [left])).toEqual([left, new Int16Array(0)]);
    expect(drawnRows(1, [left, new Int16Array(4)])).toEqual([left]);
    expect(drawnRows(2, undefined)).toEqual([new Int16Array(0), new Int16Array(0)]);
  });
});
