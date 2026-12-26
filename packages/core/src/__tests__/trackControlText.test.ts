import { describe, it, expect } from 'vitest';
import {
  callTextFunction,
  DEFAULT_TRACK_CONTROL_TEXT as t,
  readableText,
  recordedClipName,
  recordingPreviewName,
  shownClipName,
  shownTrackName,
  trackControlName,
} from '../trackControlText';
import * as core from '../index';

describe('track control text', () => {
  it('speaks the word, then the track', () => {
    expect(trackControlName('Mute', 'Vocals')).toBe('Mute, Vocals');
  });

  it('speaks the word alone with no track', () => {
    expect(trackControlName('Pan', '')).toBe('Pan');
  });

  it('writes the volume as a whole percentage', () => {
    expect(t.formatVolume(1)).toBe('100%');
    expect(t.formatVolumeText(0.755)).toBe('76%');
    expect(t.formatVolumeText(0)).toBe('0%');
  });

  it('shows the pan as a side letter and an amount, centre as C', () => {
    expect(t.formatPan(-0.3)).toBe('L30');
    expect(t.formatPan(0.3)).toBe('R30');
    expect(t.formatPan(0)).toBe('C');
    expect(t.formatPan(-0.004)).toBe('C');
  });

  it('speaks the pan in words', () => {
    expect(t.formatPanText(-0.3)).toBe('Left 30');
    expect(t.formatPanText(1)).toBe('Right 100');
    expect(t.formatPanText(0.004)).toBe('Centre');
  });

  it('names the track buttons with the track', () => {
    expect(t.removeTrack('Kick')).toBe('Remove track Kick');
    expect(t.moveTrackUp('Kick')).toBe('Move track up Kick');
    expect(t.moveTrackDown('Kick')).toBe('Move track down Kick');
    expect(t.dragToReorder('Kick')).toBe('Drag to reorder track Kick');
  });

  it('has the spoken words and the untitled word', () => {
    expect([t.mute, t.solo, t.volume, t.pan, t.untitledTrack]).toEqual([
      'Mute',
      'Solo',
      'Volume',
      'Pan',
      'Untitled',
    ]);
  });

  it('cannot be changed by a reader', () => {
    expect(Object.isFrozen(t)).toBe(true);
  });

  it("gives an app function's string, an empty one included", () => {
    const problems: string[] = [];
    expect(
      callTextFunction(
        (n: string) => `Stumm, ${n}`,
        'Kick',
        (d) => problems.push(d)
      )
    ).toBe('Stumm, Kick');
    expect(
      callTextFunction(
        () => '',
        'Kick',
        (d) => problems.push(d)
      )
    ).toBe('');
    expect(problems).toEqual([]);
  });

  it('gives undefined and says why for a throw or a value that is not a string', () => {
    const problems: string[] = [];
    const onProblem = (d: string) => problems.push(d);
    expect(callTextFunction(() => 42, 1, onProblem)).toBeUndefined();
    expect(
      callTextFunction(
        () => {
          throw new Error('boom');
        },
        1,
        onProblem
      )
    ).toBeUndefined();
    expect(problems).toEqual(['returned number, not a string', 'threw (Error: boom)']);
  });

  it('trims a text, and reads an empty or whitespace one as no text', () => {
    expect(readableText('Mute')).toBe('Mute');
    expect(readableText(' Mute ')).toBe('Mute');
    expect(readableText('')).toBeUndefined();
    expect(readableText('  \t\n')).toBeUndefined();
    expect(readableText(undefined)).toBeUndefined();
    expect(readableText(5)).toBeUndefined();
  });

  it('shows the untitled word for a track whose name is empty, blank or not a string', () => {
    expect(shownTrackName('Vocals', 'Untitled')).toBe('Vocals');
    expect(shownTrackName(' Vox ', 'Untitled')).toBe('Vox');
    expect(shownTrackName('', 'Untitled')).toBe('Untitled');
    expect(shownTrackName('   ', 'Sans titre')).toBe('Sans titre');
    expect(shownTrackName(0, 'Untitled')).toBe('Untitled');
    expect(shownTrackName(null, 'Untitled')).toBe('Untitled');
  });

  it("shows a clip's name, else its track's name, else the untitled word", () => {
    expect(shownClipName('Take 2', 'Vocals', 'Untitled')).toBe('Take 2');
    expect(shownClipName(' Take 2 ', 'Vocals', 'Untitled')).toBe('Take 2');
    expect(shownClipName(undefined, 'Vocals', 'Untitled')).toBe('Vocals');
    expect(shownClipName('', 'Vocals', 'Untitled')).toBe('Vocals');
    expect(shownClipName('   ', ' Vox ', 'Untitled')).toBe('Vox');
    expect(shownClipName(undefined, '', 'Untitled')).toBe('Untitled');
    expect(shownClipName('  ', '  ', 'Sans titre')).toBe('Sans titre');
    // From plain JavaScript: a name that is not a string is no name.
    expect(shownClipName(7, 'Vocals', 'Untitled')).toBe('Vocals');
    expect(shownClipName(null, null, 'Untitled')).toBe('Untitled');
  });

  it('is exported from the package entry', () => {
    expect(core.readableText).toBe(readableText);
    expect(core.shownTrackName).toBe(shownTrackName);
    expect(core.shownClipName).toBe(shownClipName);
    expect(core.callTextFunction).toBe(callTextFunction);
    expect(core.DEFAULT_TRACK_CONTROL_TEXT).toBe(t);
    expect(core.trackControlName).toBe(trackControlName);
  });
});

describe('recorded take names (#1179)', () => {
  it("is the page's name, trimmed", () => {
    expect(recordedClipName('  Vocal take ')).toBe('Vocal take');
    expect(recordingPreviewName('  Vocal take ')).toBe('Vocal take');
  });

  it('is the default word for no name: none, blank, or not a string', () => {
    for (const none of [undefined, '', '   ', 42, null]) {
      expect(recordedClipName(none)).toBe('Recording');
      expect(recordingPreviewName(none)).toBe('Recording\u2026');
    }
  });

  it('exports the two defaults from the package entry', () => {
    expect(core.DEFAULT_RECORDING_CLIP_NAME).toBe('Recording');
    expect(core.DEFAULT_RECORDING_PREVIEW_NAME).toBe('Recording\u2026');
  });
});
