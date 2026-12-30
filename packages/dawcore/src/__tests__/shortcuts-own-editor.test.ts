/**
 * An annotation widget asks only the shortcuts of its own editor before it
 * takes a key (#1170). Two editors on one page, with real lanes and lists; the
 * key events are real ones' shape (`composed`), so what a widget leaves alone
 * reaches the document listeners of both <daw-keyboard-shortcuts>.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import '../index'; // registers all elements
import { matchesKeyBinding, registerShortcutsFirst } from '@waveform-playlist/core';
import type { DawAnnotationTrackElement } from '../elements/daw-annotation-track';
import type { DawAnnotationListElement } from '../elements/daw-annotation-list';
import type { DawKeyboardShortcutsElement } from '../elements/daw-keyboard-shortcuts';
import type { DawEditorElement } from '../elements/daw-editor';

const flush = () => new Promise((r) => setTimeout(r, 0));
const key = (k: string) =>
  new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, composed: true });

interface Side {
  editor: DawEditorElement;
  track: DawAnnotationTrackElement;
  shortcuts: DawKeyboardShortcutsElement;
  stop: ReturnType<typeof vi.spyOn>;
  playing: boolean;
}

/** An editor with one annotation track and its shortcuts; `isPlaying` is the test's. */
function side(id: string): Side {
  const editor = document.createElement('daw-editor') as DawEditorElement;
  editor.innerHTML =
    `<daw-annotation-track id="${id}" editable>` +
    `<daw-annotation id="${id}1" start="0" end="2">One</daw-annotation>` +
    `<daw-annotation id="${id}2" start="2" end="4">Two</daw-annotation>` +
    '</daw-annotation-track>' +
    '<daw-keyboard-shortcuts playback></daw-keyboard-shortcuts>';
  document.body.appendChild(editor);
  const made: Side = {
    editor,
    track: editor.querySelector('daw-annotation-track')!,
    shortcuts: editor.querySelector('daw-keyboard-shortcuts') as DawKeyboardShortcutsElement,
    stop: vi.spyOn(editor, 'stop').mockImplementation(() => {
      made.playing = false;
    }),
    playing: false,
  };
  Object.defineProperty(editor, 'isPlaying', { get: () => made.playing });
  return made;
}

/** A <daw-annotation-list> of track `id`, in `parent`. */
function listOf(id: string, parent: Element): DawAnnotationListElement {
  const list = document.createElement('daw-annotation-list') as DawAnnotationListElement;
  list.setAttribute('for', id);
  parent.appendChild(list);
  return list;
}

const settle = async () => {
  await flush();
  for (const el of document.querySelectorAll<DawEditorElement>('daw-editor, daw-annotation-list')) {
    await el.updateComplete;
  }
};

describe("the shortcuts that go before a widget's keys are its own editor's (#1170)", () => {
  let a: Side;
  let b: Side;
  const boxes = (s: Side) =>
    Array.from(s.editor.shadowRoot!.querySelectorAll<HTMLElement>('.annotation-box'));
  const cells = (list: DawAnnotationListElement) =>
    Array.from(list.shadowRoot!.querySelectorAll<HTMLElement>('[role="gridcell"]'));

  beforeEach(async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    a = side('a');
    b = side('b');
    await settle();
  });

  afterEach(() => {
    document.body.replaceChildren();
    vi.restoreAllMocks();
  });

  it.each(['lane', 'list'])(
    "A plays: Escape in B's %s deselects in B and goes no further; the next one stops A",
    async (widget) => {
      const list = listOf('b', document.body);
      await settle();
      const item = widget === 'lane' ? boxes(b)[0] : cells(list)[0];
      b.track.activeAnnotationId = 'b1';
      a.playing = true;

      item.dispatchEvent(key('Escape'));
      expect(b.track.activeAnnotationId).toBeNull();
      expect(a.stop).not.toHaveBeenCalled();

      item.dispatchEvent(key('Escape'));
      expect(a.stop).toHaveBeenCalledTimes(1);
    }
  );

  it('B plays: the first Escape in B stops it and keeps the selection', () => {
    b.track.activeAnnotationId = 'b1';
    b.playing = true;
    boxes(b)[0].dispatchEvent(key('Escape'));
    expect(b.stop).toHaveBeenCalledTimes(1);
    expect(b.track.activeAnnotationId).toBe('b1');
  });

  it("a list inside A of B's track asks B's shortcuts, for F2 too", async () => {
    const ofA = vi.fn();
    const ofB = vi.fn();
    a.shortcuts.customShortcuts = [{ key: 'ArrowDown', action: ofA }];
    b.shortcuts.customShortcuts = [{ key: 'F2', action: ofB }];
    const list = listOf('b', a.editor);
    await settle();
    b.track.activeAnnotationId = 'b1';

    cells(list)[0].dispatchEvent(key('ArrowDown'));
    expect(ofA).not.toHaveBeenCalled();
    expect(b.track.activeAnnotationId).toBe('b2');

    const left = key('F2');
    const enterRow = vi.spyOn(list as unknown as { _enterRow(id: string): void }, '_enterRow');
    cells(list)[0].dispatchEvent(left);
    expect(ofB).toHaveBeenCalledTimes(1);
    expect(enterRow).not.toHaveBeenCalled();

    b.shortcuts.customShortcuts = [];
    a.shortcuts.customShortcuts = [{ key: 'F2', action: ofA }];
    cells(list)[0].dispatchEvent(key('F2'));
    expect(ofA).not.toHaveBeenCalled();
    expect(enterRow).toHaveBeenCalledTimes(1);
  });

  it('shortcuts moved to another editor go before the keys there, and no longer here', () => {
    const action = vi.fn();
    b.shortcuts.customShortcuts = [{ key: 'ArrowRight', action }];
    a.editor.appendChild(b.shortcuts);

    boxes(b)[0].dispatchEvent(key('ArrowRight'));
    expect(action).not.toHaveBeenCalled();
    expect(b.track.activeAnnotationId).not.toBeNull();

    boxes(a)[0].dispatchEvent(key('ArrowRight'));
    expect(action).toHaveBeenCalledTimes(1);
    expect(a.track.activeAnnotationId).toBeNull();
  });

  it('a track moved to another editor asks the shortcuts there', async () => {
    const ofA = vi.fn();
    const ofB = vi.fn();
    a.shortcuts.customShortcuts = [{ key: 'ArrowDown', action: ofA }];
    b.shortcuts.customShortcuts = [{ key: 'ArrowUp', action: ofB }];
    const list = listOf('b', document.body);
    a.editor.appendChild(b.track);
    await settle();

    cells(list)[0].dispatchEvent(key('ArrowDown'));
    expect(ofA).toHaveBeenCalledTimes(1);
    expect(b.track.activeAnnotationId).toBeNull();
    cells(list)[0].dispatchEvent(key('ArrowUp'));
    expect(ofB).not.toHaveBeenCalled();
    expect(b.track.activeAnnotationId).not.toBeNull();
  });

  it("a shortcut of A whose key the page reserves in B runs once from either editor's lane", () => {
    const shortcut = { key: 'ArrowRight', action: vi.fn() };
    a.shortcuts.customShortcuts = [shortcut];
    const release = registerShortcutsFirst(b.editor, (e) => matchesKeyBinding(e, shortcut));
    for (const each of [a, b]) {
      shortcut.action.mockClear();
      boxes(each)[0].dispatchEvent(key('ArrowRight'));
      expect(shortcut.action).toHaveBeenCalledTimes(1);
      expect(each.track.activeAnnotationId).toBeNull();
    }
    release();
    shortcut.action.mockClear();
    boxes(b)[0].dispatchEvent(key('ArrowRight'));
    expect(shortcut.action).not.toHaveBeenCalled();
  });

  it('shortcuts outside any editor go before no widget, and run on every other press', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const action = vi.fn();
    const outside = document.createElement('daw-keyboard-shortcuts') as DawKeyboardShortcutsElement;
    outside.customShortcuts = [{ key: 'ArrowRight', action }];
    document.body.appendChild(outside);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0][0])).toContain('a key that a focused annotation uses');

    boxes(b)[0].dispatchEvent(key('ArrowRight'));
    expect(action).not.toHaveBeenCalled();
    expect(b.track.activeAnnotationId).not.toBeNull();

    document.body.dispatchEvent(key('ArrowRight'));
    expect(action).toHaveBeenCalledTimes(1);
  });
});
