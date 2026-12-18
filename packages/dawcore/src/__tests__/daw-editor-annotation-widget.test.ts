import { describe, it, expect, beforeAll, vi, beforeEach, afterEach } from 'vitest';
import '../index'; // registers all elements
import type { DawAnnotationTrackElement } from '../elements/daw-annotation-track';
import type { DawEditorElement } from '../elements/daw-editor';

/**
 * The editor's annotation lane is a listbox of options (#723): one Tab stop,
 * the keys act only while focus is on a box, and focus follows a selection
 * made with a key in this lane. The list's keys: daw-annotation-track-keyboard.test.ts.
 */

beforeAll(async () => {
  await import('../elements/daw-editor');
});

beforeEach(() => {
  vi.stubGlobal('devicePixelRatio', 1);
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('no fetch in lane tests')));
  const mockCtx = {
    clearRect: vi.fn(),
    resetTransform: vi.fn(),
    save: vi.fn(),
    restore: vi.fn(),
    clip: vi.fn(),
    rect: vi.fn(),
    scale: vi.fn(),
    fillRect: vi.fn(),
    beginPath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    setLineDash: vi.fn(),
    stroke: vi.fn(),
    fill: vi.fn(),
    fillText: vi.fn(),
    roundRect: vi.fn(),
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    font: '',
    textBaseline: '',
    globalAlpha: 1,
  };
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
    mockCtx as unknown as CanvasRenderingContext2D
  );
});

function makeMockAdapter() {
  const ctx = {
    sampleRate: 48000,
    state: 'suspended' as AudioContextState,
    destination: {} as AudioDestinationNode,
    resume: vi.fn().mockResolvedValue(undefined),
    decodeAudioData: vi.fn(),
    close: vi.fn().mockResolvedValue(undefined),
  };
  return {
    audioContext: ctx as unknown as AudioContext,
    ppqn: 960,
    setTracks: vi.fn(),
    updateTrack: vi.fn(),
    setTempo: vi.fn(),
    play: vi.fn(),
    pause: vi.fn(),
    stop: vi.fn(),
    seek: vi.fn(),
    init: vi.fn().mockResolvedValue(undefined),
    dispose: vi.fn(),
    isPlaying: vi.fn().mockReturnValue(false),
  };
}

const flush = () => new Promise((r) => setTimeout(r, 0));

const key = (k: string, init: KeyboardEventInit = {}) =>
  new KeyboardEvent('keydown', {
    key: k,
    bubbles: true,
    cancelable: true,
    composed: true,
    ...init,
  });

describe('<daw-editor> annotation lane (the listbox widget)', () => {
  let editor: DawEditorElement;
  let track: DawAnnotationTrackElement;

  const lane = () => editor.shadowRoot!.querySelector('.annotation-lane') as HTMLElement;
  const boxes = () => Array.from(lane().querySelectorAll<HTMLElement>('.annotation-box'));
  const box = (i: number) => boxes()[i];
  const settle = async () => {
    await flush();
    await editor.updateComplete;
  };

  beforeEach(async () => {
    editor = document.createElement('daw-editor') as DawEditorElement;
    editor.adapter = makeMockAdapter() as unknown as DawEditorElement['adapter'];
    document.body.appendChild(editor);
    editor.innerHTML =
      '<daw-annotation-track id="lyrics">' +
      '<daw-annotation id="a" start="1" end="3">Hello</daw-annotation>' +
      '<daw-annotation id="b" start="3" end="5.5">World</daw-annotation>' +
      '<daw-annotation id="c" start="6" end="7"></daw-annotation>' +
      '</daw-annotation-track>';
    track = editor.querySelector('daw-annotation-track')!;
    await settle();
  });

  afterEach(() => {
    editor.remove();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('a horizontal listbox named by the track, its boxes options named by label and range', async () => {
    expect(lane().getAttribute('role')).toBe('listbox');
    expect(lane().getAttribute('aria-orientation')).toBe('horizontal');
    expect(lane().getAttribute('aria-label')).toBe('Annotations');
    expect(boxes().map((b) => b.getAttribute('role'))).toEqual(['option', 'option', 'option']);
    expect(boxes().map((b) => b.getAttribute('aria-label'))).toEqual([
      'Hello 0:01.000–0:03.000',
      'World 0:03.000–0:05.500',
      '0:06.000–0:07.000',
    ]);
    // The name holds the label the box shows (WCAG 2.5.3): with box-label="id", the id.
    track.boxLabel = 'id';
    await track.updateComplete;
    await settle();
    expect(box(0).getAttribute('aria-label')).toBe('a 0:01.000–0:03.000');
    track.name = 'Lyrics';
    await track.updateComplete;
    await settle();
    expect(lane().getAttribute('aria-label')).toBe('Lyrics');
    track.name = ' ';
    await track.updateComplete;
    await settle();
    expect(lane().getAttribute('aria-label')).toBe('Annotations');
  });

  it('the edge handles have no role and no Tab stop', async () => {
    track.editable = true;
    await track.updateComplete;
    await settle();
    const handles = lane().querySelectorAll('.annotation-boundary');
    expect(handles.length).toBe(6);
    handles.forEach((h) => {
      expect(h.hasAttribute('role')).toBe(false);
      expect(h.hasAttribute('tabindex')).toBe(false);
    });
  });

  it('roving tabindex: the first box with no selection, else the selected one; aria-selected', async () => {
    expect(boxes().map((b) => b.getAttribute('tabindex'))).toEqual(['0', '-1', '-1']);
    expect(boxes().map((b) => b.getAttribute('aria-selected'))).toEqual([
      'false',
      'false',
      'false',
    ]);
    track.activeAnnotationId = 'c';
    await settle();
    expect(boxes().map((b) => b.getAttribute('tabindex'))).toEqual(['-1', '-1', '0']);
    expect(boxes().map((b) => b.getAttribute('aria-selected'))).toEqual(['false', 'false', 'true']);
  });

  it('a selection made elsewhere moves the Tab stop and takes no focus', async () => {
    const outside = document.createElement('button');
    document.body.appendChild(outside);
    try {
      outside.focus();
      track.activeAnnotationId = 'b';
      await settle();
      expect(box(1).getAttribute('tabindex')).toBe('0');
      expect(document.activeElement).toBe(outside);
    } finally {
      outside.remove();
    }
  });

  it('keys on <body> do nothing', () => {
    document.body.dispatchEvent(key('ArrowRight'));
    expect(track.activeAnnotationId).toBeNull();
    track.activeAnnotationId = 'a';
    document.body.dispatchEvent(key('Escape'));
    expect(track.activeAnnotationId).toBe('a');
  });

  it('ArrowRight on a box selects the next, and focus follows the selection', async () => {
    track.activeAnnotationId = 'a';
    await settle();
    box(0).focus();
    const right = key('ArrowRight');
    box(0).dispatchEvent(right);
    expect(right.defaultPrevented).toBe(true);
    expect(track.activeAnnotationId).toBe('b');
    await settle();
    expect(editor.shadowRoot!.activeElement).toBe(box(1));
    box(1).dispatchEvent(key('End'));
    await settle();
    expect(track.activeAnnotationId).toBe('c');
    expect(editor.shadowRoot!.activeElement).toBe(box(2));
  });

  it('a key on a box that is no annotation key there goes on to the page', () => {
    const below = vi.fn();
    document.addEventListener('keydown', below);
    try {
      box(0).dispatchEvent(key('Escape')); // nothing selected: Stop's, not ours
      expect(below).toHaveBeenCalledTimes(1);
      box(0).dispatchEvent(key('ArrowRight'));
      expect(below).toHaveBeenCalledTimes(1);
    } finally {
      document.removeEventListener('keydown', below);
    }
  });

  it('Escape on the selected box deselects and leaves focus there', async () => {
    track.activeAnnotationId = 'b';
    await settle();
    box(1).focus();
    box(1).dispatchEvent(key('Escape'));
    expect(track.activeAnnotationId).toBeNull();
    await settle();
    expect(editor.shadowRoot!.activeElement).toBe(box(1));
  });

  it('Enter on a box selects its annotation and plays it', () => {
    const play = vi.spyOn(editor, '_playAnnotation').mockResolvedValue(undefined);
    box(1).dispatchEvent(key('Enter'));
    expect(track.activeAnnotationId).toBe('b');
    expect(play).toHaveBeenCalledWith(
      track,
      expect.objectContaining({ id: 'b', start: 3, end: 5.5 })
    );
  });

  it('boundary keys on a box need editable', async () => {
    track.activeAnnotationId = 'a';
    box(0).dispatchEvent(key(']'));
    expect(track.annotations[0].start).toBe(1);
    track.editable = true;
    await track.updateComplete;
    box(0).dispatchEvent(key(']'));
    expect(track.annotations[0].start).toBeCloseTo(1.01);
  });

  it("the page's own shortcut on the key runs in its place", () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const shortcuts = document.createElement('daw-keyboard-shortcuts') as HTMLElement & {
      customShortcuts: unknown[];
    };
    const action = vi.fn();
    shortcuts.customShortcuts = [{ key: 'ArrowRight', action }];
    document.body.appendChild(shortcuts);
    try {
      box(0).dispatchEvent(key('ArrowRight'));
      expect(action).toHaveBeenCalledTimes(1);
      expect(track.activeAnnotationId).toBeNull();
    } finally {
      // Its check is in core's page-wide set while connected.
      shortcuts.remove();
    }
  });

  describe('the focused annotation removed (the boxes are keyed by id)', () => {
    const focusedBox = () => editor.shadowRoot!.activeElement as HTMLElement | null;
    const remove = (id: string) => track.querySelector(`daw-annotation[id="${id}"]`)!.remove();

    it('focus moves to the next annotation, which becomes the Tab stop', async () => {
      track.activeAnnotationId = 'b';
      await settle();
      box(1).focus();
      remove('b');
      await settle();
      expect(focusedBox()?.dataset.annotationId).toBe('c');
      expect(boxes().map((b) => b.getAttribute('tabindex'))).toEqual(['-1', '0']);
      // The selection goes with its annotation, as before.
      expect(track.activeAnnotationId).toBeNull();
      // The keys act from there: with nothing selected, an arrow selects the focused one.
      focusedBox()!.dispatchEvent(key('ArrowLeft'));
      expect(track.activeAnnotationId).toBe('c');
    });

    it('the last one removed: focus moves to the one before it', async () => {
      box(2).focus();
      remove('c');
      await settle();
      expect(focusedBox()?.dataset.annotationId).toBe('b');
      expect(box(1).getAttribute('tabindex')).toBe('0');
    });

    it('nothing left: focus is not moved', async () => {
      box(0).focus();
      remove('b');
      remove('c');
      await settle();
      remove('a');
      await settle();
      expect(boxes()).toHaveLength(0);
      expect(focusedBox()).toBeNull();
    });

    it('focus on another box stays on that annotation', async () => {
      track.activeAnnotationId = 'c';
      await settle();
      const c = box(2);
      c.focus();
      remove('b');
      await settle();
      expect(focusedBox()).toBe(c);
      expect(c.dataset.annotationId).toBe('c');
      expect(c.getAttribute('tabindex')).toBe('0');
    });

    it('focus outside the lane is not moved', async () => {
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

    it('a removal on another track moves no focus in this lane', async () => {
      const other = document.createElement('daw-annotation-track') as DawAnnotationTrackElement;
      // The same ids as this lane's: only the track of the focused lane counts.
      other.innerHTML =
        '<daw-annotation id="b" start="1" end="2">Other</daw-annotation>' +
        '<daw-annotation id="c" start="2" end="3">Other</daw-annotation>';
      editor.appendChild(other);
      await settle();
      const b = box(1);
      b.focus();
      other.querySelector('daw-annotation[id="b"]')!.remove();
      await settle();
      expect(focusedBox()).toBe(b);
    });

    it('removing the annotation track drawn first keeps focus on the box (lanes are keyed by track)', async () => {
      // Tracks are drawn in the order they connected: this one is drawn second.
      track.remove();
      const first = document.createElement('daw-annotation-track') as DawAnnotationTrackElement;
      first.innerHTML = '<daw-annotation id="x" start="1" end="2">First</daw-annotation>';
      editor.appendChild(first);
      await settle();
      editor.appendChild(track);
      await settle();
      const lanes = () => editor.shadowRoot!.querySelectorAll<HTMLElement>('.annotation-lane');
      expect(lanes()).toHaveLength(2);
      const b = lanes()[1].querySelector<HTMLElement>('[data-annotation-id="b"]')!;
      b.focus();
      first.remove();
      await settle();
      expect(lanes()).toHaveLength(1);
      expect(focusedBox()).toBe(b);
    });

    describe('several changes before the lane is drawn again', () => {
      const el = (id: string) => track.querySelector<HTMLElement>(`daw-annotation[id="${id}"]`)!;
      const read = () => track.annotations;

      it('a rename, then an annotation added: focus stays on the renamed one', async () => {
        box(1).focus();
        el('b').id = 'b2';
        read();
        const added = document.createElement('daw-annotation');
        added.id = 'e';
        added.setAttribute('start', '8');
        added.setAttribute('end', '9');
        track.appendChild(added);
        read();
        await settle();
        expect(focusedBox()?.dataset.annotationId).toBe('b2');
      });

      it('the next one renamed, then the focused one removed: focus and the Tab stop on the renamed one', async () => {
        box(1).focus();
        el('c').id = 'c2';
        read();
        remove('b');
        await settle();
        expect(focusedBox()?.dataset.annotationId).toBe('c2');
        expect(focusedBox()?.getAttribute('tabindex')).toBe('0');
      });

      it('two renames of the focused one: focus follows both', async () => {
        box(1).focus();
        el('b').id = 'b2';
        read();
        el('b2').id = 'b3';
        read();
        await settle();
        expect(focusedBox()?.dataset.annotationId).toBe('b3');
      });

      it('the remembered annotation renamed: the Tab stop memory follows it', async () => {
        track.activeAnnotationId = 'b';
        track.clearSelection();
        await settle();
        box(2).focus();
        // The focused one's rename begins the batch; the remembered one's comes later in it.
        el('c').id = 'c2';
        read();
        el('b').id = 'b2';
        await settle();
        expect(focusedBox()?.dataset.annotationId).toBe('c2');
        expect(boxes().map((x) => x.getAttribute('tabindex'))).toEqual(['-1', '0', '-1']);
      });

      it('focus the page moved out of the lane in the same task is not taken back', async () => {
        const outside = document.createElement('button');
        document.body.appendChild(outside);
        try {
          box(1).focus();
          // A change the track reports (a rename of another annotation).
          el('c').id = 'c2';
          read();
          outside.focus();
          await settle();
          expect(document.activeElement).toBe(outside);
        } finally {
          outside.remove();
        }
      });

      it('a batch ends when the lane is drawn: a later rename is decided from the new focus', async () => {
        box(1).focus();
        remove('b');
        await settle();
        expect(focusedBox()?.dataset.annotationId).toBe('c');
        box(0).focus();
        el('a').id = 'a2';
        await settle();
        expect(focusedBox()?.dataset.annotationId).toBe('a2');
      });

      it('node reuse while focus is in the lane: the memory keeps the id still listed', async () => {
        const d = document.createElement('daw-annotation');
        d.id = 'd';
        d.setAttribute('start', '8');
        d.setAttribute('end', '9');
        track.appendChild(d);
        track.activeAnnotationId = 'b';
        track.clearSelection();
        await settle();
        box(3).focus();
        // A framework drops "a" by reusing nodes: renamed {a→b, b→c}.
        const [n1, n2, n3] = ['a', 'b', 'c'].map(el);
        n1.id = 'b';
        n1.setAttribute('start', '3');
        n1.setAttribute('end', '5.5');
        n2.id = 'c';
        n2.setAttribute('end', '7');
        n2.setAttribute('start', '6');
        n3.remove();
        await settle();
        expect(boxes().map((x) => x.dataset.annotationId)).toEqual(['b', 'c', 'd']);
        expect(focusedBox()?.dataset.annotationId).toBe('d');
        expect(boxes().map((x) => x.getAttribute('tabindex'))).toEqual(['0', '-1', '-1']);
      });

      it('renamed, then replaced by a new element with the old id: nothing moves', async () => {
        track.activeAnnotationId = 'b';
        track.clearSelection();
        await settle();
        box(1).focus();
        const b = el('b');
        b.id = 'b2';
        read();
        const clone = b.cloneNode(true) as HTMLElement;
        clone.id = 'b';
        b.replaceWith(clone);
        read();
        await settle();
        expect(boxes().map((x) => x.dataset.annotationId)).toEqual(['a', 'b', 'c']);
        expect(focusedBox()?.dataset.annotationId).toBe('b');
        expect(boxes().map((x) => x.getAttribute('tabindex'))).toEqual(['-1', '0', '-1']);
      });

      it('moved to another track and back: the memory as it was before the batch', async () => {
        const other = document.createElement('daw-annotation-track') as DawAnnotationTrackElement;
        editor.appendChild(other);
        track.activeAnnotationId = 'b';
        track.clearSelection();
        await settle();
        // In one task: a rename made while focus is elsewhere, then focus in the
        // lane and a move out and back (the move's removal is reported by removeIds).
        el('b').id = 'b2';
        read();
        box(2).focus();
        const c = el('c');
        other.appendChild(c);
        void other.annotations;
        read();
        track.appendChild(c);
        read();
        await settle();
        expect(boxes().map((x) => x.dataset.annotationId)).toEqual(['a', 'b2', 'c']);
        expect(focusedBox()?.dataset.annotationId).toBe('c');
        expect(boxes().map((x) => x.getAttribute('tabindex'))).toEqual(['-1', '0', '-1']);
      });

      it('removed and put back: focus stays, the Tab stop memory as it was', async () => {
        track.activeAnnotationId = 'a';
        track.clearSelection();
        await settle();
        box(1).focus();
        const b = el('b');
        b.remove();
        read();
        track.insertBefore(b, el('c'));
        read();
        await settle();
        expect(focusedBox()?.dataset.annotationId).toBe('b');
        expect(boxes().map((x) => x.getAttribute('tabindex'))).toEqual(['0', '-1', '-1']);
      });
    });

    it('a rename with focus outside the lane: the Tab stop memory follows it', async () => {
      track.activeAnnotationId = 'c';
      track.clearSelection();
      await settle();
      track.querySelector('daw-annotation[id="c"]')!.id = 'c2';
      await settle();
      expect(focusedBox()).toBeNull();
      expect(boxes().map((x) => x.getAttribute('tabindex'))).toEqual(['-1', '-1', '0']);
      expect(box(2).dataset.annotationId).toBe('c2');
    });

    it('a rename of the focused annotation leaves the Tab stop where it was', async () => {
      track.activeAnnotationId = 'a';
      track.clearSelection();
      await settle();
      box(2).focus();
      track.querySelector('daw-annotation[id="c"]')!.id = 'c2';
      await settle();
      expect(focusedBox()?.dataset.annotationId).toBe('c2');
      expect(boxes().map((x) => x.getAttribute('tabindex'))).toEqual(['0', '-1', '-1']);
    });

    it('a rename of the focused annotation keeps focus on it', async () => {
      track.activeAnnotationId = 'b';
      await settle();
      box(1).focus();
      track.querySelector('daw-annotation[id="b"]')!.id = 'b2';
      await settle();
      expect(focusedBox()?.dataset.annotationId).toBe('b2');
    });
  });
});
