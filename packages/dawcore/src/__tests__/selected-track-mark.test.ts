/**
 * #1116 and #1191: the selected track, as React draws it. Core's lines over
 * the track's controls row and timeline row, core's bar at the start of the
 * controls, in `--daw-selected-track-indicator-color`; the controls row is a
 * group named after the track, `aria-current` while it is selected; a MIDI
 * clip changes its background and not its notes.
 */
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from 'vitest';
import type { CSSResult } from 'lit';
import {
  FORCED_SELECTED_TRACK_BAR_WIDTH,
  FORCED_SYSTEM_COLORS,
  SELECTED_TRACK_BAR_WIDTH,
  SELECTED_TRACK_LINE_WIDTH,
} from '@waveform-playlist/core';
import { appendTrackElement, mountEditor, tick } from './helpers/editor-harness';
import { themeVar } from '../styles/theme';

beforeAll(async () => {
  await import('../elements/daw-editor');
  await import('../elements/daw-track');
  await import('../elements/daw-audio-clip');
  await import('../elements/daw-midi-clip');
  await import('../elements/daw-piano-roll');
  await import('../elements/daw-track-controls');
  await import('../elements/daw-selection');
  await import('../elements/daw-playhead');
});

beforeEach(() => {
  vi.stubGlobal('devicePixelRatio', 1);
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('fetch should not be called')));
});

afterEach(() => {
  document.body.replaceChildren();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Editor = any;
const NOTES = [{ midi: 60, name: 'C4', startBeat: 0, durationBeats: 1, velocity: 0.8 }];

async function editorWith(...names: string[]): Promise<{ editor: Editor; ids: string[] }> {
  const editor: Editor = await mountEditor();
  const ids: string[] = [];
  for (const name of names) {
    ids.push((await appendTrackElement(editor, { name, midi: { notes: NOTES } })).trackId);
  }
  await drawn(editor);
  return { editor, ids };
}
async function drawn(editor: Editor) {
  await tick(2);
  await editor.updateComplete;
}
const inEditor = (editor: Editor, selector: string): HTMLElement[] => [
  ...editor.shadowRoot.querySelectorAll(selector),
];
const controlsRow = (editor: Editor, id: string) =>
  inEditor(editor, `.controls-row[data-track-id="${id}"]`)[0];
const timelineRow = (editor: Editor, id: string) =>
  inEditor(editor, `.track-row[data-track-id="${id}"]`)[0];

describe('the selected track, for a screen reader', () => {
  it('each controls row is a group named as the track is shown, aria-current while selected', async () => {
    const { editor, ids } = await editorWith('Vocals', '  ');
    const read = () =>
      ids.map((id) => {
        const row = controlsRow(editor, id);
        return ['role', 'aria-label', 'aria-current'].map((name) => row.getAttribute(name));
      });
    expect(read()).toEqual([
      ['group', 'Vocals', null],
      ['group', 'Untitled', null],
    ]);
    editor.selectedTrackId = ids[1];
    editor.trackControlStrings = { untitledTrack: 'Sans titre' };
    await drawn(editor);
    expect(read()).toEqual([
      ['group', 'Vocals', null],
      ['group', 'Sans titre', 'true'],
    ]);
  });

  it("a row with the page's own controls has them too", async () => {
    const editor: Editor = await mountEditor({
      html: '<daw-track name="Bass" kind="midi"><div slot="controls"><button>FX</button></div></daw-track>',
    });
    await drawn(editor);
    const id = editor.querySelector('daw-track').trackId;
    editor.selectedTrackId = id;
    await drawn(editor);
    const row = controlsRow(editor, id);
    expect(row.querySelector('slot')).not.toBeNull();
    expect([row.getAttribute('aria-label'), row.getAttribute('aria-current')]).toEqual([
      'Bass',
      'true',
    ]);
    expect(row.querySelectorAll('.selected-mark')).toHaveLength(1);
  });
});

describe('the mark of the selected track', () => {
  it('is drawn over the controls and the row of the selected track alone', async () => {
    const { editor, ids } = await editorWith('A', 'B');
    expect(inEditor(editor, '.selected-mark')).toEqual([]);
    editor.selectedTrackId = ids[1];
    await drawn(editor);
    expect(inEditor(editor, '.selected-mark')).toHaveLength(2);
    expect(controlsRow(editor, ids[1]).querySelectorAll('.selected-mark')).toHaveLength(1);
    // Before the clips: at the z-index of their trim handles, it is under them.
    expect(timelineRow(editor, ids[1]).firstElementChild?.className).toBe('selected-mark');
  });

  const cssOf = (tag: string) =>
    [(customElements.get(tag) as unknown as { styles: CSSResult | CSSResult[] }).styles]
      .flat()
      .map((sheet) => sheet.cssText)
      .join('\n')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/\s+/g, ' ')
      .trim();
  /** The body of the first rule whose selector is exactly `selector` (comments left out). */
  const rule = (css: string, selector: string) => {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const body = css.match(new RegExp(`(?:^|[{}] ?)${escaped} \\{([^}]*)\\}`))?.[1].trim();
    expect(body, selector).toBeDefined();
    return body!;
  };

  it("is core's lines, with core's bar on the controls, and takes no pointer", () => {
    const css = cssOf('daw-editor');
    const mark = rule(css, '.selected-mark');
    expect(mark).toContain(
      `border: 0 solid ${themeVar('--daw-selected-track-indicator-color').cssText};`
    );
    expect(mark).toContain(`border-top-width: ${SELECTED_TRACK_LINE_WIDTH}px;`);
    expect(mark).toContain(`border-bottom-width: ${SELECTED_TRACK_LINE_WIDTH}px;`);
    expect(mark).toContain('pointer-events: none;');
    expect(rule(css, '.controls-row > .selected-mark')).toBe(
      `border-left-width: ${SELECTED_TRACK_BAR_WIDTH}px;`
    );
  });

  it("the strip's controls start clear of the bar, with room for a button's focus ring", () => {
    const start = Number(
      rule(cssOf('daw-track-controls'), ':host').match(/padding: \S+ \S+ \S+ (\d+)px;/)?.[1]
    );
    // A browser's ring reaches up to 5px out of a button (WebKit, Firefox).
    expect(start).toBeGreaterThanOrEqual(FORCED_SELECTED_TRACK_BAR_WIDTH + 5);
  });

  it('is above the clip headers, and under the trim handles, the selection and the playhead', () => {
    const css = cssOf('daw-editor');
    const z = (selector: string, from = css) =>
      Number(rule(from, selector).match(/z-index: (\d+)/)?.[1]);
    expect(z('.selected-mark')).toBeGreaterThan(z('.clip-header'));
    expect(z('.selected-mark')).toBeLessThanOrEqual(z('.clip-boundary'));
    for (const tag of ['daw-selection', 'daw-playhead']) {
      expect(z('.selected-mark')).toBeLessThan(z(':host', cssOf(tag)));
    }
  });

  it("in forced colours takes core's system colour, with the wider bar on the controls", () => {
    const css = cssOf('daw-editor');
    const media = css.slice(css.indexOf('@media (forced-colors: active) { .selected-mark'));
    expect(rule(media, '.selected-mark')).toBe(
      `forced-color-adjust: none; border-color: ${FORCED_SYSTEM_COLORS.selectedTrack};`
    );
    expect(rule(media, '.controls-row > .selected-mark')).toBe(
      `border-left-width: ${FORCED_SELECTED_TRACK_BAR_WIDTH}px;`
    );
  });

  it("the selected row and a selected MIDI clip take their backgrounds from the page's properties", () => {
    expect(
      rule(cssOf('daw-editor'), '.track-row.selected, .track-row[data-track-drag-source]')
    ).toBe(`background: ${themeVar('--daw-selected-track-background').cssText};`);
    expect(rule(cssOf('daw-piano-roll'), ':host([selected]) .container')).toBe(
      `background: ${themeVar('--daw-piano-roll-selected-background').cssText};`
    );
  });
});
