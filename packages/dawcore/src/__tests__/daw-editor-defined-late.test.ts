/**
 * A <daw-editor> defined after its children connected (#981): a page that
 * imports the data elements before the editor, or whose editor script loads
 * later. Until then the editor's children are inside a plain element.
 *
 * - Calls into the plain element behave as with no editor (#981): no
 *   TypeError from a method the plain element does not have.
 * - Once the editor is defined, it registers the <daw-track> and
 *   <daw-annotation-track> children already inside it: their connected
 *   events went out while nothing listened.
 *
 * A file of its own, run in order: <daw-editor> is defined in the middle of
 * it, and a definition cannot be undone (skill unit-testing).
 */
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import '../elements/daw-track';
import '../elements/daw-clip';
import '../elements/daw-annotation';
import '../elements/daw-annotation-track';
import '../elements/daw-annotation-list';
import '../elements/daw-keyboard-shortcuts';
import type { DawEditorElement } from '../elements/daw-editor';
import type { DawTrackElement } from '../elements/daw-track';
import type { DawAnnotationTrackElement } from '../elements/daw-annotation-track';
import type { DawAnnotationListElement } from '../elements/daw-annotation-list';
import type { DawKeyboardShortcutsElement } from '../elements/daw-keyboard-shortcuts';

const nextTask = () => new Promise((resolve) => setTimeout(resolve, 0));

let editor: DawEditorElement;
let track: DawTrackElement;
let annotationTrack: DawAnnotationTrackElement;
let list: DawAnnotationListElement;
let shortcuts: DawKeyboardShortcutsElement;
/** Every warning while the editor is plain, from the first connect on. */
const plainWarnings: string[] = [];

beforeAll(async () => {
  vi.stubGlobal('devicePixelRatio', 1);
  vi.spyOn(console, 'warn').mockImplementation((...args: unknown[]) => {
    if (!customElements.get('daw-editor')) plainWarnings.push(args.map(String).join(' '));
  });
  document.body.innerHTML =
    '<daw-editor>' +
    '<daw-track name="Drums"></daw-track>' +
    '<daw-annotation-track id="sections" height="48">' +
    '<daw-annotation id="intro" start="0" end="1">Intro</daw-annotation>' +
    '</daw-annotation-track>' +
    '<daw-keyboard-shortcuts playback></daw-keyboard-shortcuts>' +
    '</daw-editor>' +
    '<daw-annotation-list for="sections" time-display="bars"></daw-annotation-list>';
  editor = document.querySelector('daw-editor') as DawEditorElement;
  track = document.querySelector('daw-track') as DawTrackElement;
  annotationTrack = document.querySelector('daw-annotation-track') as DawAnnotationTrackElement;
  list = document.querySelector('daw-annotation-list') as DawAnnotationListElement;
  shortcuts = document.querySelector('daw-keyboard-shortcuts') as DawKeyboardShortcutsElement;
  // The children's connected events go out while the editor is plain.
  await nextTask();
});

afterAll(() => {
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('before <daw-editor> is defined', () => {
  it('the editor is a plain element', () => {
    expect(customElements.get('daw-editor')).toBeUndefined();
  });

  it('playActive() warns that the editor is not defined yet and plays nothing', () => {
    annotationTrack.activeAnnotationId = 'intro';
    expect(() => annotationTrack.playActive()).not.toThrow();
    expect(plainWarnings).toContainEqual(expect.stringMatching(/playActive: .*not defined yet/));
  });

  it("<daw-track>'s effects methods throw the effects API's own error", () => {
    expect(() => track.addEffect('reverb')).toThrow(/<daw-editor> is not defined yet/);
    expect(track.effects).toEqual([]);
  });

  it('getEffectsState() resolves with no effects', async () => {
    await expect(track.getEffectsState()).resolves.toEqual([]);
  });

  it('<daw-keyboard-shortcuts> holds no preset shortcuts and a key fails nothing', () => {
    const errors: Event[] = [];
    const onError = (e: Event) => errors.push(e);
    document.addEventListener('daw-error', onError);
    try {
      expect(shortcuts.shortcuts).toEqual([]);
      document.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }));
      expect(errors).toEqual([]);
      expect(plainWarnings).not.toContainEqual(expect.stringMatching(/Keyboard shortcut failed/));
    } finally {
      document.removeEventListener('daw-error', onError);
    }
  });

  it('<daw-keyboard-shortcuts> does not warn that it is outside an editor', () => {
    expect(plainWarnings).not.toContainEqual(expect.stringMatching(/must be placed inside/));
  });

  it('<daw-annotation-list time-display="bars"> draws times, without the no-editor warning', async () => {
    await expect(list.updateComplete).resolves.toBe(true);
    expect(list.shadowRoot?.textContent).toContain('0:00.000');
    expect(plainWarnings).not.toContainEqual(expect.stringMatching(/found no parent <daw-editor>/));
  });
});

describe('once <daw-editor> is defined', () => {
  beforeAll(async () => {
    // A browser upgrades the editor inside define(), before any
    // whenDefined() callback runs; happy-dom upgrades only on connect.
    const define = customElements.define.bind(customElements);
    const spy = vi.spyOn(customElements, 'define').mockImplementation((name, ctor, options) => {
      define(name, ctor, options);
      if (name === 'daw-editor') customElements.upgrade(document.body);
    });
    try {
      await import('../elements/daw-editor');
    } finally {
      spy.mockRestore();
    }
    expect(editor.constructor).toBe(customElements.get('daw-editor'));
    await editor.updateComplete;
  });

  it('registers the <daw-track> already inside it', () => {
    expect(editor.tracks.map((t) => t.trackId)).toEqual([track.trackId]);
  });

  it('draws the lane of the <daw-annotation-track> already inside it', async () => {
    await editor.updateComplete;
    const lanes = editor.shadowRoot?.querySelectorAll('.annotation-lane') ?? [];
    expect(lanes.length).toBe(1);
  });

  it('registers each child once when their own events arrive later', async () => {
    track.remove();
    editor.prepend(track); // a reconnect announces the track again
    await nextTask();
    await editor.updateComplete;
    expect(editor.tracks.map((t) => t.trackId)).toEqual([track.trackId]);
    expect(editor.shadowRoot?.querySelectorAll('.annotation-lane').length).toBe(1);
  });

  it('<daw-keyboard-shortcuts> links to the editor once it is defined', () => {
    expect(shortcuts.shortcuts.map((s) => s.description)).toContain('Play/Pause');
  });

  it('<daw-annotation-list time-display="bars"> draws bars once the editor is defined', async () => {
    await list.updateComplete;
    expect(list.shadowRoot?.textContent).toContain('1.1 – ');
  });
});
