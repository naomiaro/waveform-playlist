import { describe, it, expect } from 'vitest';
import { FORCED_COLORS_QUERY, FORCED_SYSTEM_COLORS } from '../forcedColors';
import * as core from '../index';

describe('forced colours', () => {
  it('is the media query of a forced palette', () => {
    expect(FORCED_COLORS_QUERY).toBe('(forced-colors: active)');
  });

  it('draws the content in the text colour, the grid and the fades in grey text, the position, the range and the loop in the selection colour, a slider in grey text and text, a focus ring in the selection colour, a pressed button in the selection colours, a clip trim handle and the mark of the selected track in the selection colour', () => {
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
      pressedFill: 'Highlight',
      pressedText: 'HighlightText',
      clipBoundary: 'Highlight',
      selectedTrack: 'Highlight',
    });
  });

  it('cannot be changed by a reader', () => {
    expect(Object.isFrozen(FORCED_SYSTEM_COLORS)).toBe(true);
  });

  it('is exported from the package entry', () => {
    expect(core.FORCED_COLORS_QUERY).toBe(FORCED_COLORS_QUERY);
    expect(core.FORCED_SYSTEM_COLORS).toBe(FORCED_SYSTEM_COLORS);
  });
});
