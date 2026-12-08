import { describe, it, expect, beforeAll, afterEach, vi } from 'vitest';
import {
  DEFAULT_TRACK_CONTROL_STRINGS,
  resolveTrackControlStrings,
} from '../elements/track-control-strings';
import { DEFAULT_TRACK_CONTROL_TEXT } from '@waveform-playlist/core';
import { mountEditor } from './helpers/editor-harness';
import { trackControlHostOf, type TrackControlHost } from '../interactions/track-control-host';

beforeAll(async () => {
  await import('../elements/daw-editor');
});

afterEach(() => {
  document.body.querySelectorAll('daw-editor').forEach((el) => el.remove());
  vi.restoreAllMocks();
});

const target = () => document.createElement('div');

describe('the English defaults', () => {
  const d = DEFAULT_TRACK_CONTROL_STRINGS;

  it('visible words', () => {
    expect([d.volume, d.pan, d.mute, d.solo]).toEqual(['Volume', 'Pan', 'M', 'S']);
  });

  it('volume readout and spoken value', () => {
    expect(d.formatVolume(1)).toBe('100%');
    expect(d.formatVolume(0.456)).toBe('46%');
    expect(d.formatVolumeText(0.5)).toBe('50%');
  });

  it('pan readout and spoken value', () => {
    expect([d.formatPan(0), d.formatPan(-0.3), d.formatPan(0.25), d.formatPan(-0.004)]).toEqual([
      'C',
      'L30',
      'R25',
      'C',
    ]);
    expect([d.formatPanText(0), d.formatPanText(-0.3), d.formatPanText(1)]).toEqual([
      'Centre',
      'Left 30',
      'Right 100',
    ]);
  });

  it('the strip buttons', () => {
    expect(d.removeTrack('Kick')).toBe('Remove track Kick');
    expect(d.moveTrackUp('Kick')).toBe('Move track up Kick');
    expect(d.moveTrackDown('Kick')).toBe('Move track down Kick');
    expect(d.dragToReorder('Kick')).toBe('Drag to reorder track Kick');
  });

  it('no label functions by default', () => {
    expect(d.muteLabel).toBeUndefined();
    expect(d.soloLabel).toBeUndefined();
    expect(d.volumeLabel).toBeUndefined();
    expect(d.panLabel).toBeUndefined();
  });
});

describe('untitledTrack', () => {
  it('defaults to Untitled and takes the app word', () => {
    const el = document.createElement('div');
    expect(resolveTrackControlStrings(undefined, el).untitledTrack).toBe('Untitled');
    expect(resolveTrackControlStrings({ untitledTrack: 'Sans titre' }, el).untitledTrack).toBe(
      'Sans titre'
    );
  });

  it('an empty or whitespace untitledTrack keeps the default; a non-string warns once', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const el = document.createElement('div');
    expect(resolveTrackControlStrings({ untitledTrack: '' }, el).untitledTrack).toBe('Untitled');
    expect(resolveTrackControlStrings({ untitledTrack: '  ' }, el).untitledTrack).toBe('Untitled');
    expect(resolveTrackControlStrings({ untitledTrack: 3 as never }, el).untitledTrack).toBe(
      'Untitled'
    );
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0][0])).toContain(
      'trackControlStrings.untitledTrack is not a string'
    );
  });

  it('trims the words and untitledTrack, as the React editor does (#1109)', () => {
    const el = document.createElement('div');
    const r = resolveTrackControlStrings({ mute: ' Stumm ', untitledTrack: ' Sans titre ' }, el);
    expect(r.mute).toBe('Stumm');
    expect(r.supplied.has('mute')).toBe(true);
    expect(r.untitledTrack).toBe('Sans titre');
  });

  it('untitledTrack is not recorded in supplied', () => {
    const el = document.createElement('div');
    expect(resolveTrackControlStrings({ untitledTrack: 'X' }, el).supplied.size).toBe(0);
  });
});

describe('resolveTrackControlStrings', () => {
  it('undefined is the defaults with nothing supplied', () => {
    const r = resolveTrackControlStrings(undefined, target());
    expect(r.mute).toBe('M');
    expect(r.formatPan(-0.3)).toBe('L30');
    expect([...r.supplied]).toEqual([]);
  });

  it('a partial object keeps the other defaults', () => {
    const r = resolveTrackControlStrings(
      { mute: 'Stumm', removeTrack: (n) => `Spur ${n} entfernen` },
      target()
    );
    expect(r.mute).toBe('Stumm');
    expect(r.solo).toBe('S');
    expect(r.volume).toBe('Volume');
    expect(r.removeTrack('Kick')).toBe('Spur Kick entfernen');
    expect(r.moveTrackUp('Kick')).toBe('Move track up Kick');
  });

  it('supplied names exactly the visible words given', () => {
    const r = resolveTrackControlStrings(
      { mute: 'Stumm', pan: 'Panorama', muteLabel: (n) => n, formatVolume: () => 'x' },
      target()
    );
    expect([...r.supplied].sort()).toEqual(['mute', 'pan']);
  });

  it('formatPan alone is also the resolved formatPanText', () => {
    const r = resolveTrackControlStrings({ formatPan: (v) => `${v} p` }, target());
    expect(r.formatPan(0.5)).toBe('0.5 p');
    expect(r.formatPanText(0.5)).toBe('0.5 p');
    // The volume pair keeps the English text formatter.
    expect(r.formatVolumeText(0.5)).toBe('50%');
  });

  it('formatVolume alone is also the resolved formatVolumeText; both given stay apart', () => {
    const alone = resolveTrackControlStrings({ formatVolume: () => '-6 dB' }, target());
    expect(alone.formatVolumeText(0.5)).toBe('-6 dB');
    const both = resolveTrackControlStrings(
      { formatVolume: () => '-6 dB', formatVolumeText: () => 'minus 6 decibels' },
      target()
    );
    expect(both.formatVolume(0.5)).toBe('-6 dB');
    expect(both.formatVolumeText(0.5)).toBe('minus 6 decibels');
  });

  it('a throwing function falls back and warns once', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const r = resolveTrackControlStrings(
      {
        formatPan: () => {
          throw new Error('bad pan');
        },
      },
      target()
    );
    expect(r.formatPan(-0.3)).toBe('L30');
    expect(r.formatPan(0.25)).toBe('R25');
    // Its text twin is the same function: the English text, with no new warning.
    expect(r.formatPanText(-0.3)).toBe('Left 30');
    const warnings = warn.mock.calls.filter((c) => /formatPan/.test(String(c[0])));
    expect(warnings).toHaveLength(1);
  });

  it('one warning per function, also when the thrown message changes', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const r = resolveTrackControlStrings(
      {
        formatPan: (v) => {
          throw new Error('bad ' + v);
        },
      },
      target()
    );
    for (const v of [0.1, 0.2, 0.3]) {
      r.formatPan(v);
      r.formatPanText(v);
    }
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0][0])).toMatch(/formatPan.*bad 0\.1/);
  });

  it('null is "not given", as in the React editor: the default, no warning (#1168)', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const r = resolveTrackControlStrings(
      { mute: null, untitledTrack: null, muteLabel: null, formatPan: null } as never,
      target()
    );
    expect(r.mute).toBe('M');
    expect(r.untitledTrack).toBe('Untitled');
    expect(r.formatPan(0)).toBe('C');
    expect([...r.supplied]).toEqual([]);
    expect(warn).not.toHaveBeenCalled();
  });

  it('an empty word is not supplied', () => {
    const r = resolveTrackControlStrings({ mute: '', solo: '  ' }, target());
    expect(r.mute).toBe('M');
    expect(r.solo).toBe('S');
    expect([...r.supplied]).toEqual([]);
  });

  it('a function that returns no string falls back like one that throws', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const r = resolveTrackControlStrings(
      { removeTrack: (() => undefined) as unknown as (n: string) => string },
      target()
    );
    expect(r.removeTrack('Kick')).toBe('Remove track Kick');
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('a function that returns an empty or blank text gives the default, with no warning (#1109)', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const r = resolveTrackControlStrings(
      {
        removeTrack: () => '',
        moveTrackUp: () => '  ',
        moveTrackDown: () => '',
        dragToReorder: () => '\t',
        formatVolume: () => '',
        formatPan: () => ' ',
        formatVolumeText: () => '',
        formatPanText: () => '  ',
        muteLabel: () => '   ',
      },
      target()
    );
    expect(r.removeTrack('Kick')).toBe('Remove track Kick');
    expect(r.moveTrackUp('Kick')).toBe('Move track up Kick');
    expect(r.moveTrackDown('Kick')).toBe('Move track down Kick');
    expect(r.dragToReorder('Kick')).toBe('Drag to reorder track Kick');
    expect(r.formatVolume(0.75)).toBe('75%');
    expect(r.formatPan(-0.3)).toBe('L30');
    expect(r.formatVolumeText(0.75)).toBe('75%');
    expect(r.formatPanText(0)).toBe('Centre');
    // A label falls back to '', which the spoken-name order reads as not supplied.
    expect(r.muteLabel!('Kick')).toBe('');
    expect(warn).not.toHaveBeenCalled();
  });

  it("the defaults are core's texts, shared with the React editor (#1109)", () => {
    const d = DEFAULT_TRACK_CONTROL_STRINGS;
    expect(d.formatPanText).toBe(DEFAULT_TRACK_CONTROL_TEXT.formatPanText);
    expect(d.removeTrack).toBe(DEFAULT_TRACK_CONTROL_TEXT.removeTrack);
    expect(d.untitledTrack).toBe(DEFAULT_TRACK_CONTROL_TEXT.untitledTrack);
  });

  it("a throwing label function returns '' (the spoken-name order goes on) and warns once", () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const r = resolveTrackControlStrings(
      {
        muteLabel: () => {
          throw new Error('bad label');
        },
      },
      target()
    );
    expect(r.muteLabel?.('Kick')).toBe('');
    expect(r.muteLabel?.('Snare')).toBe('');
    expect(warn).toHaveBeenCalledTimes(1);
  });
});

describe('editor.trackControlStrings', () => {
  function hostOf(editor: Element): TrackControlHost {
    const host = trackControlHostOf(editor);
    if (!host || host === 'undefined-yet') throw new Error('no host');
    return host;
  }

  it('the host resolves the assigned object over English', async () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const editor = (await mountEditor({ adapter: null })) as any;
    expect(hostOf(editor)._trackControlStrings().mute).toBe('M');
    editor.trackControlStrings = { mute: 'Muet' };
    expect(hostOf(editor)._trackControlStrings().mute).toBe('Muet');
    expect(hostOf(editor)._trackControlStrings().solo).toBe('S');
  });

  it('assigning a new object notifies a _subscribeTrackControls listener; mutating it in place does not', async () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const editor = (await mountEditor({ adapter: null })) as any;
    const listener = vi.fn();
    const stop = hostOf(editor)._subscribeTrackControls(listener);
    const strings = { mute: 'Muet' };
    editor.trackControlStrings = strings;
    expect(listener).toHaveBeenCalledTimes(1);
    strings.mute = 'Stumm';
    expect(listener).toHaveBeenCalledTimes(1);
    // The same object again is no change.
    editor.trackControlStrings = strings;
    expect(listener).toHaveBeenCalledTimes(1);
    editor.trackControlStrings = { mute: 'Stumm' };
    expect(listener).toHaveBeenCalledTimes(2);
    expect(hostOf(editor)._trackControlStrings().mute).toBe('Stumm');
    stop();
  });

  it('a value set before the editor connects is kept', async () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const editor = document.createElement('daw-editor') as any;
    editor.trackControlStrings = { solo: 'Solo' };
    document.body.appendChild(editor);
    expect(hostOf(editor)._trackControlStrings().solo).toBe('Solo');
  });
});
