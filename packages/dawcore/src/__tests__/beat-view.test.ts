import { describe, expect, it } from 'vitest';
import { beatOfUnits } from '@waveform-playlist/core';
import { meterUnits, pixelAtBeat } from '../utils/beat-view';

describe('pixelAtBeat', () => {
  it('draws a beat a hair off its unit where the grid line of that unit is', () => {
    const zoom = { ticksPerPixel: 960 };
    expect(pixelAtBeat(1 - 1e-9, zoom)).toBe(1);
    expect(pixelAtBeat(beatOfUnits(322_559), zoom)).toBeLessThan(1);
  });
});

describe('meterUnits', () => {
  it('gives the same list for the same one, so a render that changes nothing draws nothing', () => {
    const meters = [
      { beat: 0, numerator: 3, denominator: 4 },
      { beat: 3, numerator: 4, denominator: 4 },
    ];
    expect(meterUnits(meters).map(({ tick }) => tick)).toEqual([0, 967_680]);
    expect(meterUnits(meters)).toBe(meterUnits(meters));
  });
});
