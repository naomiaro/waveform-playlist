import { describe, it, expect } from 'vitest';
import { drawnChannelCount } from '../drawnChannels';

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
