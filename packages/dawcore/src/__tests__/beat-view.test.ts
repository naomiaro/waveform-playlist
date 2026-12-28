import { describe, expect, it } from 'vitest';
import { beatOfUnits } from '@waveform-playlist/core';
import { pixelAtBeat } from '../utils/beat-view';

describe('pixelAtBeat', () => {
  it('draws a beat a hair off its unit where the grid line of that unit is', () => {
    const zoom = { ticksPerPixel: 960 };
    expect(pixelAtBeat(1 - 1e-9, zoom)).toBe(1);
    expect(pixelAtBeat(beatOfUnits(322_559), zoom)).toBeLessThan(1);
  });
});
