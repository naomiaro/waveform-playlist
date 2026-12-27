import { describe, it, expect } from 'vitest';
import { clipControlsText, DEFAULT_CLIP_CONTROLS_TEXT } from '../clips/controlsText';

describe('clipControlsText', () => {
  it('is English for an app that gives nothing', () => {
    expect(clipControlsText()).toEqual(DEFAULT_CLIP_CONTROLS_TEXT);
    expect(clipControlsText(null)).toEqual(DEFAULT_CLIP_CONTROLS_TEXT);
  });

  it("puts the app's words over it, trimmed", () => {
    expect(clipControlsText({ start: ' Anfang ' })).toEqual({
      ...DEFAULT_CLIP_CONTROLS_TEXT,
      start: 'Anfang',
    });
  });

  it('keeps English for a blank text and for one that is not a string', () => {
    const given = { removeClip: '  ', moveLater: 3 } as unknown as { removeClip: string };
    expect(clipControlsText(given)).toEqual(DEFAULT_CLIP_CONTROLS_TEXT);
  });

  it('names no two controls alike', () => {
    const names = Object.values(DEFAULT_CLIP_CONTROLS_TEXT);
    expect(new Set(names).size).toBe(names.length);
  });
});
