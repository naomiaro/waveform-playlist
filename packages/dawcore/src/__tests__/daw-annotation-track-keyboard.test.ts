import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import '../elements/daw-annotation';
import '../elements/daw-annotation-track';
import '../elements/daw-annotation-list';
import '../elements/daw-keyboard-shortcuts';
import type { DawAnnotationTrackElement } from '../elements/daw-annotation-track';
import type { DawAnnotationListElement } from '../elements/daw-annotation-list';

/**
 * The annotation keys act only while focus is in an annotation widget (#723):
 * here the list (a grid of one cell per row). The lane's tests (a listbox in
 * the editor) are in daw-editor-annotation-widget.test.ts.
 */

const flush = () => new Promise((r) => setTimeout(r, 0));

const key = (k: string, init: KeyboardEventInit = {}) =>
  new KeyboardEvent('keydown', {
    key: k,
    bubbles: true,
    cancelable: true,
    composed: true,
    ...init,
  });

describe('<daw-annotation-list> keys (the grid widget)', () => {
  let track: DawAnnotationTrackElement;
  let list: DawAnnotationListElement;

  const cells = () =>
    Array.from(list.shadowRoot!.querySelectorAll<HTMLElement>('[role="gridcell"]'));
  const cell = (i: number) => cells()[i];
  const field = (i: number) => cell(i).querySelector<HTMLElement>('.annotation-row-text')!;
  const focused = () => list.shadowRoot!.activeElement;
  const settle = async () => {
    await flush();
    await list.updateComplete;
  };

  beforeEach(async () => {
    track = document.createElement('daw-annotation-track') as DawAnnotationTrackElement;
    track.id = 'kb-track';
    track.innerHTML =
      '<daw-annotation id="a" start="0" end="2">A</daw-annotation>' +
      '<daw-annotation id="b" start="2" end="4">B</daw-annotation>' +
      '<daw-annotation id="c" start="4" end="6">C</daw-annotation>';
    document.body.appendChild(track);
    list = document.createElement('daw-annotation-list') as DawAnnotationListElement;
    list.setAttribute('for', 'kb-track');
    document.body.appendChild(list);
    await settle();
  });

  afterEach(() => {
    track.remove();
    list.remove();
    vi.restoreAllMocks();
  });

  describe('roles and the Tab stop', () => {
    it('a grid named by the track, one row per annotation holding one gridcell', async () => {
      const grid = list.shadowRoot!.querySelector('[role="grid"]')!;
      expect(grid.getAttribute('aria-label')).toBe('Annotations');
      const rows = grid.querySelectorAll('[role="row"]');
      expect(rows).toHaveLength(3);
      rows.forEach((row) => expect(row.querySelectorAll('[role="gridcell"]')).toHaveLength(1));

      track.name = '  Lyrics ';
      await track.updateComplete;
      await settle();
      expect(grid.getAttribute('aria-label')).toBe('Lyrics');
      track.name = '   ';
      await track.updateComplete;
      await settle();
      expect(grid.getAttribute('aria-label')).toBe('Annotations');
    });

    it('with no selection the first cell is the Tab stop; the selected cell once there is one', async () => {
      expect(cells().map((c) => c.getAttribute('tabindex'))).toEqual(['0', '-1', '-1']);
      expect(cells().map((c) => c.getAttribute('aria-selected'))).toEqual([
        'false',
        'false',
        'false',
      ]);
      track.activeAnnotationId = 'b';
      await settle();
      expect(cells().map((c) => c.getAttribute('tabindex'))).toEqual(['-1', '0', '-1']);
      expect(cells().map((c) => c.getAttribute('aria-selected'))).toEqual([
        'false',
        'true',
        'false',
      ]);
    });

    it('a selection made elsewhere moves the Tab stop and takes no focus', async () => {
      const outside = document.createElement('button');
      document.body.appendChild(outside);
      outside.focus();
      track.activeAnnotationId = 'c';
      await settle();
      expect(cell(2).getAttribute('tabindex')).toBe('0');
      expect(document.activeElement).toBe(outside);
      outside.remove();
    });
  });

  it('keys on <body> do nothing: ArrowDown, Escape', () => {
    document.body.dispatchEvent(key('ArrowDown'));
    expect(track.activeAnnotationId).toBeNull();
    track.activeAnnotationId = 'a';
    document.body.dispatchEvent(key('Escape'));
    expect(track.activeAnnotationId).toBe('a');
    document.body.dispatchEvent(key('ArrowDown'));
    expect(track.activeAnnotationId).toBe('a');
  });

  describe('navigation on a cell', () => {
    it('ArrowDown moves from the focused cell, and focus follows the selection', async () => {
      track.activeAnnotationId = 'a';
      await settle();
      cell(0).focus();
      cell(0).dispatchEvent(key('ArrowDown'));
      expect(track.activeAnnotationId).toBe('b');
      await settle();
      expect(focused()).toBe(cell(1));
      expect(cell(1).getAttribute('tabindex')).toBe('0');
    });

    // A native listbox with nothing selected: the first ArrowDown selects the
    // focused option, not the one after it. The React lane does the same.
    it('with nothing selected, the first ArrowDown or ArrowUp selects the focused annotation', async () => {
      cell(0).focus();
      cell(0).dispatchEvent(key('ArrowDown'));
      expect(track.activeAnnotationId).toBe('a');
      await settle();
      expect(focused()).toBe(cell(0));
      cell(0).dispatchEvent(key('ArrowDown'));
      expect(track.activeAnnotationId).toBe('b');
      track.activeAnnotationId = null;
      await settle();
      cell(1).focus();
      cell(1).dispatchEvent(key('ArrowUp'));
      expect(track.activeAnnotationId).toBe('b');
    });

    it('a deselect leaves the Tab stop on the annotation that was selected', async () => {
      track.activeAnnotationId = 'b';
      await settle();
      track.activeAnnotationId = null;
      await settle();
      expect(cell(1).getAttribute('tabindex')).toBe('0');
      expect(cell(0).getAttribute('tabindex')).toBe('-1');
    });

    it('with nothing selected, keys move from the Tab stop (the first cell)', async () => {
      cell(0).focus();
      cell(0).dispatchEvent(key('End'));
      expect(track.activeAnnotationId).toBe('c');
      await settle();
      expect(focused()).toBe(cell(2));
      cell(2).dispatchEvent(key('Home'));
      expect(track.activeAnnotationId).toBe('a');
      cell(0).dispatchEvent(key('ArrowUp')); // wraps to the last
      expect(track.activeAnnotationId).toBe('c');
    });

    it('a key it acts on is prevented and stopped; one it does not act on goes on', () => {
      const below = vi.fn();
      document.addEventListener('keydown', below);
      try {
        const down = key('ArrowDown');
        cell(0).dispatchEvent(down);
        expect(down.defaultPrevented).toBe(true);
        expect(below).not.toHaveBeenCalled();
        // Escape with nothing selected is no annotation key: it reaches the
        // page (Stop, in <daw-keyboard-shortcuts>).
        track.activeAnnotationId = null;
        const esc = key('Escape');
        cell(0).dispatchEvent(esc);
        expect(esc.defaultPrevented).toBe(false);
        expect(below).toHaveBeenCalledTimes(1);
      } finally {
        document.removeEventListener('keydown', below);
      }
    });

    it('Escape with a selection clears it and keeps focus where it is', async () => {
      track.activeAnnotationId = 'b';
      await settle();
      cell(1).focus();
      cell(1).dispatchEvent(key('Escape'));
      expect(track.activeAnnotationId).toBeNull();
      await settle();
      expect(focused()).toBe(cell(1));
    });

    it('an Escape a drag cancel already prevented keeps the selection (#848)', () => {
      track.activeAnnotationId = 'a';
      const esc = key('Escape');
      esc.preventDefault();
      cell(0).dispatchEvent(esc);
      expect(track.activeAnnotationId).toBe('a');
    });

    it('a held key (repeat) does nothing', () => {
      cell(0).dispatchEvent(key('ArrowDown', { repeat: true }));
      expect(track.activeAnnotationId).toBeNull();
    });

    it('a key pressed in one list moves focus only there; another list of the track follows the Tab stop', async () => {
      const other = document.createElement('daw-annotation-list') as DawAnnotationListElement;
      other.setAttribute('for', 'kb-track');
      document.body.appendChild(other);
      await other.updateComplete;
      try {
        track.activeAnnotationId = 'a';
        await settle();
        cell(0).focus();
        cell(0).dispatchEvent(key('ArrowDown'));
        await settle();
        await other.updateComplete;
        expect(focused()).toBe(cell(1));
        expect(document.activeElement).toBe(list); // not the other list
        const otherCells = other.shadowRoot!.querySelectorAll('[role="gridcell"]');
        expect(otherCells[1].getAttribute('tabindex')).toBe('0');
      } finally {
        other.remove();
      }
    });
  });

  describe('Enter plays the focused annotation', () => {
    let play: ReturnType<typeof vi.fn>;
    let editor: HTMLElement;

    beforeEach(async () => {
      editor = document.createElement('daw-editor');
      document.body.appendChild(editor);
      editor.appendChild(track);
      // playActive's play of the annotation (#1082).
      play = vi.fn().mockResolvedValue(undefined);
      (editor as unknown as { _playAnnotation: unknown })._playAnnotation = play;
      await settle();
    });

    afterEach(() => editor.remove());

    it('selects an unselected annotation and plays it', () => {
      cell(1).dispatchEvent(key('Enter'));
      expect(track.activeAnnotationId).toBe('b');
      expect(play).toHaveBeenCalledWith(
        track,
        expect.objectContaining({ id: 'b', start: 2, end: 4 })
      );
    });

    it('plays the selected one', () => {
      track.activeAnnotationId = 'c';
      cell(2).dispatchEvent(key('Enter'));
      expect(play).toHaveBeenCalledWith(
        track,
        expect.objectContaining({ id: 'c', start: 4, end: 6 })
      );
    });
  });

  describe('boundary keys', () => {
    it('need editable: not acted on, and the key goes on', () => {
      track.activeAnnotationId = 'b';
      const k = key(']');
      cell(1).dispatchEvent(k);
      expect(k.defaultPrevented).toBe(false);
      expect(track.annotations[1].start).toBe(2);
    });

    it('nudge the selected annotation by 10 ms when editable', () => {
      track.editable = true;
      track.activeAnnotationId = 'b';
      cell(1).dispatchEvent(key(']'));
      expect(track.annotations[1].start).toBeCloseTo(2.01);
      cell(1).dispatchEvent(key('['));
      expect(track.annotations[1].start).toBeCloseTo(2.0);
    });

    it('that are held do nothing more once editable is off', () => {
      track.editable = true;
      track.activeAnnotationId = 'b';
      cell(1).dispatchEvent(key(']'));
      track.editable = false;
      const repeat = key(']');
      cell(1).dispatchEvent(repeat);
      expect(repeat.defaultPrevented).toBe(false);
      expect(track.annotations[1].start).toBeCloseTo(2.01);
    });

    it('need a selection', () => {
      track.editable = true;
      cell(0).dispatchEvent(key(']'));
      expect(track.annotations[0].start).toBe(0);
    });
  });

  it('remapping via annotationShortcuts replaces the defaults of that action only', () => {
    track.annotationShortcuts = { selectNext: { key: 'j' } };
    cell(0).dispatchEvent(key('ArrowDown')); // no longer bound
    expect(track.activeAnnotationId).toBeNull();
    cell(0).dispatchEvent(key('j')); // nothing selected: the focused annotation
    expect(track.activeAnnotationId).toBe('a');
    cell(0).dispatchEvent(key('j'));
    expect(track.activeAnnotationId).toBe('b');
    cell(1).dispatchEvent(key('ArrowUp')); // selectPrevious untouched
    expect(track.activeAnnotationId).toBe('a');
    track.annotationShortcuts = null; // back to the defaults
    cell(0).dispatchEvent(key('ArrowDown'));
    expect(track.activeAnnotationId).toBe('b');
  });

  it('a throwing action is caught, warned, and reported via daw-error', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const errorSpy = vi.fn();
    document.addEventListener('daw-error', errorSpy);
    try {
      track.clearSelection = () => {
        throw new Error('boom');
      };
      track.activeAnnotationId = 'a';
      expect(() => cell(0).dispatchEvent(key('Escape'))).not.toThrow();
      expect(warnSpy.mock.calls[0][0]).toContain('Annotation shortcut failed');
      expect(errorSpy).toHaveBeenCalledTimes(1);
      const detail = (errorSpy.mock.calls[0][0] as CustomEvent).detail;
      expect(detail.operation).toBe('annotation-shortcut');
      expect(detail.key).toBe('Escape');
    } finally {
      document.removeEventListener('daw-error', errorSpy);
    }
  });

  describe('row entry (F2), the grid pattern', () => {
    beforeEach(async () => {
      track.editable = true;
      await track.updateComplete;
      await settle();
    });

    it('the text field is out of the Tab order until F2 enters the row', async () => {
      expect(field(1).getAttribute('tabindex')).toBe('-1');
      cell(1).focus();
      const f2 = key('F2');
      cell(1).dispatchEvent(f2);
      expect(f2.defaultPrevented).toBe(true);
      await settle();
      expect(focused()).toBe(field(1));
      expect(field(1).getAttribute('tabindex')).toBe('0');
    });

    it('Escape in the field cancels the edit and returns focus to the cell', async () => {
      cell(1).dispatchEvent(key('F2'));
      await settle();
      field(1).textContent = 'changed';
      field(1).dispatchEvent(key('Escape'));
      await settle();
      expect(focused()).toBe(cell(1));
      expect(track.annotations[1].lines).toEqual(['B']);
      expect(field(1).getAttribute('tabindex')).toBe('-1');
    });

    it('Escape in the field stays there: the selection is kept', async () => {
      track.activeAnnotationId = 'b';
      await settle();
      cell(1).dispatchEvent(key('F2'));
      await settle();
      field(1).dispatchEvent(key('Escape'));
      expect(track.activeAnnotationId).toBe('b');
    });

    it('Enter in the field commits the edit and returns focus to the cell', async () => {
      cell(1).dispatchEvent(key('F2'));
      await settle();
      field(1).textContent = 'changed';
      field(1).dispatchEvent(key('Enter'));
      await settle();
      expect(track.annotations[1].lines).toEqual(['changed']);
      expect(focused()).toBe(cell(1));
      expect(field(1).getAttribute('tabindex')).toBe('-1');
    });

    it('focus leaving the row exits it', async () => {
      cell(1).dispatchEvent(key('F2'));
      await settle();
      const outside = document.createElement('button');
      document.body.appendChild(outside);
      outside.focus();
      await settle();
      expect(field(1).getAttribute('tabindex')).toBe('-1');
      outside.remove();
    });

    it('F2 does nothing on a track that is not editable (no field to enter)', async () => {
      track.editable = false;
      await track.updateComplete;
      await settle();
      cell(1).focus();
      const f2 = key('F2');
      cell(1).dispatchEvent(f2);
      await settle();
      expect(f2.defaultPrevented).toBe(false);
      expect(focused()).toBe(cell(1));
    });

    it('arrow keys in the field stay in it', async () => {
      cell(1).dispatchEvent(key('F2'));
      await settle();
      field(1).dispatchEvent(key('ArrowDown'));
      expect(track.activeAnnotationId).toBeNull();
    });
  });

  describe('the focused annotation removed', () => {
    const focusedId = () =>
      (focused() as HTMLElement | null)?.querySelector<HTMLElement>('.annotation-row-text')?.dataset
        .id;
    const remove = (id: string) => track.querySelector(`daw-annotation[id="${id}"]`)!.remove();

    it('focus moves to the next row, which becomes the Tab stop', async () => {
      track.activeAnnotationId = 'b';
      await settle();
      cell(1).focus();
      remove('b');
      await settle();
      expect(focusedId()).toBe('c');
      expect(cells().map((c) => c.getAttribute('tabindex'))).toEqual(['-1', '0']);
      expect(track.activeAnnotationId).toBeNull();
    });

    it('the last one removed: focus moves to the row before it', async () => {
      cell(2).focus();
      remove('c');
      await settle();
      expect(focusedId()).toBe('b');
      expect(cell(1).getAttribute('tabindex')).toBe('0');
    });

    it('focus in the text field of the removed row moves to the next cell', async () => {
      track.editable = true;
      await track.updateComplete;
      await settle();
      cell(0).dispatchEvent(key('F2'));
      await settle();
      expect(focused()).toBe(field(0));
      remove('a');
      await settle();
      expect(focusedId()).toBe('b');
      expect(focused()).toBe(cell(0));
    });

    it('nothing left: focus is not moved', async () => {
      cell(0).focus();
      remove('b');
      remove('c');
      await settle();
      remove('a');
      await settle();
      expect(cells()).toHaveLength(0);
      expect(focused()).toBeNull();
    });

    it('focus outside the list is not moved', async () => {
      const outside = document.createElement('button');
      document.body.appendChild(outside);
      try {
        outside.focus();
        remove('a');
        await settle();
        expect(document.activeElement).toBe(outside);
      } finally {
        outside.remove();
      }
    });

    describe('several changes before the list is drawn again', () => {
      const el = (id: string) => track.querySelector<HTMLElement>(`daw-annotation[id="${id}"]`)!;
      const read = () => track.annotations;

      it('a rename, then an annotation added: focus stays on the renamed one', async () => {
        cell(1).focus();
        el('b').id = 'b2';
        read();
        const added = document.createElement('daw-annotation');
        added.id = 'e';
        added.setAttribute('start', '8');
        added.setAttribute('end', '9');
        track.appendChild(added);
        read();
        await settle();
        expect(focusedId()).toBe('b2');
      });

      it('the next one renamed, then the focused one removed: focus and the Tab stop on the renamed one', async () => {
        cell(1).focus();
        el('c').id = 'c2';
        read();
        remove('b');
        await settle();
        expect(focusedId()).toBe('c2');
        expect((focused() as HTMLElement).getAttribute('tabindex')).toBe('0');
      });

      it('two renames of the focused one: focus follows both', async () => {
        cell(1).focus();
        el('b').id = 'b2';
        read();
        el('b2').id = 'b3';
        read();
        await settle();
        expect(focusedId()).toBe('b3');
      });

      it('a batch ends when the list is drawn: a later rename is decided from the new focus', async () => {
        cell(1).focus();
        remove('b');
        await settle();
        expect(focusedId()).toBe('c');
        cell(0).focus();
        el('a').id = 'a2';
        await settle();
        expect(focusedId()).toBe('a2');
      });

      it('renamed, then replaced by a new element with the old id: nothing moves', async () => {
        track.activeAnnotationId = 'b';
        track.clearSelection();
        await settle();
        cell(1).focus();
        const b = el('b');
        b.id = 'b2';
        read();
        const clone = b.cloneNode(true) as HTMLElement;
        clone.id = 'b';
        b.replaceWith(clone);
        read();
        await settle();
        expect(focusedId()).toBe('b');
        expect(cells().map((x) => x.getAttribute('tabindex'))).toEqual(['-1', '0', '-1']);
      });

      it('removed and put back: focus stays, the Tab stop memory as it was', async () => {
        track.activeAnnotationId = 'a';
        track.clearSelection();
        await settle();
        cell(1).focus();
        const b = el('b');
        b.remove();
        read();
        track.insertBefore(b, el('c'));
        read();
        await settle();
        expect(focusedId()).toBe('b');
        expect(cells().map((x) => x.getAttribute('tabindex'))).toEqual(['0', '-1', '-1']);
      });
    });

    it('a rename with focus outside the list: the Tab stop memory follows it', async () => {
      track.activeAnnotationId = 'c';
      track.clearSelection();
      await settle();
      track.querySelector('daw-annotation[id="c"]')!.id = 'c2';
      await settle();
      expect(focused()).toBeNull();
      expect(cells().map((x) => x.getAttribute('tabindex'))).toEqual(['-1', '-1', '0']);
      expect(cell(2).querySelector<HTMLElement>('.annotation-row-text')!.dataset.id).toBe('c2');
    });

    it('a rename of the focused annotation leaves the Tab stop where it was', async () => {
      track.activeAnnotationId = 'a';
      track.clearSelection();
      await settle();
      cell(2).focus();
      track.querySelector<HTMLElement>('daw-annotation[id="c"]')!.id = 'c2';
      await settle();
      expect(focusedId()).toBe('c2');
      expect(cells().map((x) => x.getAttribute('tabindex'))).toEqual(['0', '-1', '-1']);
    });

    it('a rename during an edit leaves focus in the field, and the edit commits', async () => {
      track.editable = true;
      await track.updateComplete;
      await settle();
      cell(1).dispatchEvent(key('F2'));
      await settle();
      const editing = field(1);
      track.querySelector('daw-annotation[id="b"]')!.id = 'b2';
      await settle();
      expect(focused()).toBe(editing);
      editing.textContent = 'changed';
      editing.dispatchEvent(key('Enter'));
      await settle();
      expect(track.annotations.find((a) => a.id === 'b2')?.lines).toEqual(['changed']);
    });

    it('a rename of the focused annotation keeps focus on its row', async () => {
      cell(1).focus();
      track.querySelector('daw-annotation[id="b"]')!.id = 'b2';
      await settle();
      expect(focusedId()).toBe('b2');
    });
  });

  it('a click on a row selects it and focuses its cell', () => {
    const row = list.shadowRoot!.querySelectorAll<HTMLElement>('[role="row"]')[2];
    row.click();
    expect(track.activeAnnotationId).toBe('c');
    expect(focused()).toBe(cell(2));
  });

  describe('<daw-keyboard-shortcuts> takes its keys first', () => {
    let shortcuts: HTMLElement & { customShortcuts: unknown[] };
    let host: HTMLElement;

    beforeEach(async () => {
      // The track and the shortcuts are of one editor (#1170). This file never
      // defines <daw-editor>, so it is a plain element: the checks belong to
      // it all the same, and the presets wait for its definition.
      shortcuts = document.createElement('daw-keyboard-shortcuts') as typeof shortcuts;
      host = document.createElement('daw-editor');
      document.body.appendChild(host);
      host.appendChild(track);
      await settle();
    });

    afterEach(() => host.remove());

    it("the page's own shortcut on ArrowDown and Escape runs in its place, and the selection stays", () => {
      const down = vi.fn();
      const escape = vi.fn();
      shortcuts.customShortcuts = [
        { key: 'ArrowDown', action: down },
        { key: 'Escape', action: escape },
      ];
      host.appendChild(shortcuts);
      track.activeAnnotationId = 'a';

      cell(0).dispatchEvent(key('ArrowDown'));
      expect(down).toHaveBeenCalledTimes(1);
      expect(track.activeAnnotationId).toBe('a');

      cell(0).dispatchEvent(key('Escape'));
      expect(escape).toHaveBeenCalledTimes(1);
      expect(track.activeAnnotationId).toBe('a');
    });

    it('only the combination the page bound: Shift+ArrowDown bound, ArrowDown still selects', () => {
      const down = vi.fn();
      shortcuts.customShortcuts = [{ key: 'ArrowDown', shiftKey: true, action: down }];
      host.appendChild(shortcuts);
      track.activeAnnotationId = 'a';
      cell(0).dispatchEvent(key('ArrowDown'));
      expect(down).not.toHaveBeenCalled();
      expect(track.activeAnnotationId).toBe('b');
    });

    it('the annotation key is back when the shortcuts element disconnects', () => {
      shortcuts.customShortcuts = [{ key: 'ArrowDown', action: vi.fn() }];
      host.appendChild(shortcuts);
      shortcuts.remove();
      track.activeAnnotationId = 'a';
      cell(0).dispatchEvent(key('ArrowDown'));
      expect(track.activeAnnotationId).toBe('b');
    });

    describe('Stop while playing comes before the annotation keys', () => {
      let editor: {
        isPlaying: boolean;
        stop: ReturnType<typeof vi.fn>;
        arrangement: { takes: unknown[] };
      };
      const withEditor = (
        playing: boolean,
        props: Record<string, unknown> = { playback: true }
      ) => {
        editor = { isPlaying: playing, stop: vi.fn(), arrangement: { takes: [] } };
        host.appendChild(shortcuts);
        Object.assign(shortcuts, props, { _editor: editor, _cachedShortcuts: null });
        track.activeAnnotationId = 'a';
      };

      it('playing: Escape on a cell stops and the selection stays; stopped, the next one deselects', () => {
        withEditor(true);
        cell(0).dispatchEvent(key('Escape'));
        expect(editor.stop).toHaveBeenCalledTimes(1);
        expect(track.activeAnnotationId).toBe('a');

        editor.isPlaying = false;
        cell(0).dispatchEvent(key('Escape'));
        expect(editor.stop).toHaveBeenCalledTimes(1);
        expect(track.activeAnnotationId).toBeNull();
      });

      it('Escape on <body> stops while playing and never deselects (ruling 7)', () => {
        withEditor(true);
        document.body.dispatchEvent(key('Escape'));
        expect(editor.stop).toHaveBeenCalledTimes(1);
        expect(track.activeAnnotationId).toBe('a');
        editor.isPlaying = false;
        document.body.dispatchEvent(key('Escape'));
        expect(track.activeAnnotationId).toBe('a');
      });

      it('playing without the playback preset: Escape on a cell deselects', () => {
        withEditor(true, { playback: false });
        cell(0).dispatchEvent(key('Escape'));
        expect(editor.stop).not.toHaveBeenCalled();
        expect(track.activeAnnotationId).toBeNull();
      });

      it('playing with Stop remapped: Escape deselects, and the other annotation keys still run', () => {
        withEditor(true, { playback: true, playbackShortcuts: { stop: { key: 'x' } } });
        cell(0).dispatchEvent(key('ArrowDown'));
        expect(track.activeAnnotationId).toBe('b');
        cell(1).dispatchEvent(key('Escape'));
        expect(editor.stop).not.toHaveBeenCalled();
        expect(track.activeAnnotationId).toBeNull();
      });
    });
  });
});
