import { describe, it, expect } from 'vitest';
import { FORCED_COLORS_QUERY, FORCED_GRID_MINOR_DASH, FORCED_SYSTEM_COLORS } from '../forcedColors';
import * as core from '../index';

describe('forced colours', () => {
  it('is the media query of a forced palette', () => {
    expect(FORCED_COLORS_QUERY).toBe('(forced-colors: active)');
  });

  it('draws the content in the text colour, the grid and the fades in grey text, the position, the range and the loop in the selection colour, a slider in grey text and text, a focus ring in the selection colour', () => {
    expect(FORCED_SYSTEM_COLORS).toEqual({
      waveform: 'CanvasText',
      pianoRollNote: 'CanvasText',
      rulerTick: 'CanvasText',
      gridLine: 'GrayText',
      fade: 'GrayText',
      playhead: 'Highlight',
      selection: 'Highlight',
      loopRegion: 'Highlight',
      sliderTrack: 'GrayText',
      sliderThumb: 'CanvasText',
      focusRing: 'Highlight',
    });
  });

  it('cannot be changed by a reader', () => {
    expect(Object.isFrozen(FORCED_SYSTEM_COLORS)).toBe(true);
  });

  it('is exported from the package entry', () => {
    expect(core.FORCED_COLORS_QUERY).toBe(FORCED_COLORS_QUERY);
    expect(core.FORCED_SYSTEM_COLORS).toBe(FORCED_SYSTEM_COLORS);
  });

  it("dashes the grid's minor lines 3 on, 3 off, and cannot be changed", () => {
    expect(FORCED_GRID_MINOR_DASH).toEqual([3, 3]);
    expect(Object.isFrozen(FORCED_GRID_MINOR_DASH)).toBe(true);
    expect(core.FORCED_GRID_MINOR_DASH).toBe(FORCED_GRID_MINOR_DASH);
  });
});
