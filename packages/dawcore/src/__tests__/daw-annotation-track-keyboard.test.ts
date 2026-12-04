import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import '../elements/daw-annotation';
import '../elements/daw-annotation-track';
import '../elements/daw-keyboard-shortcuts';
import type { DawAnnotationTrackElement } from '../elements/daw-annotation-track';

const flush = () => new Promise((r) => setTimeout(r, 0));

const key = (k: string, init: KeyboardEventInit = {}) =>
  new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init });

describe('<daw-annotation-track> keyboard controls', () => {
  let track: DawAnnotationTrackElement;

  beforeEach(async () => {
    track = document.createElement('daw-annotation-track') as DawAnnotationTrackElement;
    track.keyboardControls = true;
    track.innerHTML =
      '<daw-annotation id="a" start="0" end="2">A</daw-annotation>' +
      '<daw-annotation id="b" start="2" end="4">B</daw-annotation>';
    document.body.appendChild(track);
    await flush();
  });

  afterEach(() => {
    track.remove();
  });

  describe("the page's own shortcut on an annotation key runs in its place (#823)", () => {
    let shortcuts: HTMLElement & { customShortcuts: unknown[] };

    beforeEach(() => {
      // Outside an editor it warns that the presets are inactive; the custom
      // shortcuts still run.
      vi.spyOn(console, 'warn').mockImplementation(() => {});
      shortcuts = document.createElement('daw-keyboard-shortcuts') as typeof shortcuts;
    });

    afterEach(() => {
      shortcuts.remove();
      vi.restoreAllMocks();
    });

    it('ArrowDown and Escape go to the custom shortcuts, and the selection stays', () => {
      const down = vi.fn();
      const escape = vi.fn();
      shortcuts.customShortcuts = [
        { key: 'ArrowDown', action: down },
        { key: 'Escape', action: escape },
      ];
      document.body.appendChild(shortcuts);
      track.activeAnnotationId = 'a';

      document.body.dispatchEvent(key('ArrowDown'));
      expect(down).toHaveBeenCalledTimes(1);
      expect(track.activeAnnotationId).toBe('a');

      document.body.dispatchEvent(key('Escape'));
      expect(escape).toHaveBeenCalledTimes(1);
      expect(track.activeAnnotationId).toBe('a');
    });

    it('only the combination the page bound: Shift+ArrowDown bound, ArrowDown still selects', () => {
      const down = vi.fn();
      shortcuts.customShortcuts = [{ key: 'ArrowDown', shiftKey: true, action: down }];
      document.body.appendChild(shortcuts);
      track.activeAnnotationId = 'a';
      document.body.dispatchEvent(key('ArrowDown'));
      expect(down).not.toHaveBeenCalled();
      expect(track.activeAnnotationId).toBe('b');
    });

    it('customShortcuts set to null is no shortcuts: the annotation keys still run', () => {
      (shortcuts as { customShortcuts: unknown }).customShortcuts = null;
      document.body.appendChild(shortcuts);
      expect(shortcuts.customShortcuts).toEqual([]);
      track.activeAnnotationId = 'a';
      document.body.dispatchEvent(key('ArrowDown'));
      expect(track.activeAnnotationId).toBe('b');
    });

    describe('Stop while playing comes before the annotation keys', () => {
      let editor: { isPlaying: boolean; stop: ReturnType<typeof vi.fn> };
      const withEditor = (
        playing: boolean,
        props: Record<string, unknown> = { playback: true }
      ) => {
        editor = { isPlaying: playing, stop: vi.fn() };
        document.body.appendChild(shortcuts);
        Object.assign(shortcuts, props, { _editor: editor, _cachedShortcuts: null });
        track.activeAnnotationId = 'a';
      };

      it('playing: Escape stops and the selection stays; stopped, the next one deselects', () => {
        withEditor(true);
        document.body.dispatchEvent(key('Escape'));
        expect(editor.stop).toHaveBeenCalledTimes(1);
        expect(track.activeAnnotationId).toBe('a');

        editor.isPlaying = false;
        document.body.dispatchEvent(key('Escape'));
        expect(editor.stop).toHaveBeenCalledTimes(1);
        expect(track.activeAnnotationId).toBeNull();
      });

      it('every connected shortcuts element is asked, not only the first', () => {
        const first = document.createElement('daw-keyboard-shortcuts');
        document.body.appendChild(first);
        withEditor(true);
        document.body.dispatchEvent(key('Escape'));
        expect(editor.stop).toHaveBeenCalledTimes(1);
        expect(track.activeAnnotationId).toBe('a');
        first.remove();
      });

      it('playing without the playback preset: Escape deselects', () => {
        withEditor(true, { playback: false });
        document.body.dispatchEvent(key('Escape'));
        expect(editor.stop).not.toHaveBeenCalled();
        expect(track.activeAnnotationId).toBeNull();
      });

      it('playing with Stop remapped: Escape deselects, and the other annotation keys still run', () => {
        withEditor(true, { playback: true, playbackShortcuts: { stop: { key: 'x' } } });
        document.body.dispatchEvent(key('ArrowDown'));
        expect(track.activeAnnotationId).toBe('b');
        document.body.dispatchEvent(key('Escape'));
        expect(editor.stop).not.toHaveBeenCalled();
        expect(track.activeAnnotationId).toBeNull();
      });
    });

    it('the annotation key is back when the shortcuts element disconnects', () => {
      shortcuts.customShortcuts = [{ key: 'ArrowDown', action: vi.fn() }];
      document.body.appendChild(shortcuts);
      shortcuts.remove();
      track.activeAnnotationId = 'a';
      document.body.dispatchEvent(key('ArrowDown'));
      expect(track.activeAnnotationId).toBe('b');
    });
  });

  it('ArrowDown with no selection selects the first annotation', () => {
    document.body.dispatchEvent(key('ArrowDown'));
    expect(track.activeAnnotationId).toBe('a');
  });

  it('listens in the capture phase: a listener at the target that stops propagation does not hide the key', () => {
    const stop = (e: Event) => e.stopPropagation();
    document.body.addEventListener('keydown', stop);
    try {
      document.body.dispatchEvent(key('ArrowDown'));
      expect(track.activeAnnotationId).toBe('a');
    } finally {
      document.body.removeEventListener('keydown', stop);
    }
  });

  it('navigation and consumption: matched keys stopPropagation before bubble listeners', () => {
    track.activeAnnotationId = 'a';
    const bubbleSpy = vi.fn();
    document.addEventListener('keydown', bubbleSpy); // bubble phase, like <daw-keyboard-shortcuts>
    document.body.dispatchEvent(key('ArrowDown'));
    expect(track.activeAnnotationId).toBe('b');
    expect(bubbleSpy).not.toHaveBeenCalled(); // consumed in capture phase
    document.removeEventListener('keydown', bubbleSpy);
  });

  it('Escape with a selection clears it and is consumed', () => {
    track.activeAnnotationId = 'a';
    const bubbleSpy = vi.fn();
    document.addEventListener('keydown', bubbleSpy);
    document.body.dispatchEvent(key('Escape'));
    expect(track.activeAnnotationId).toBeNull();
    expect(bubbleSpy).not.toHaveBeenCalled();
    document.removeEventListener('keydown', bubbleSpy);
  });

  it('an Escape a drag cancel already prevented keeps the selection (#848)', () => {
    // <daw-editor>'s drag cancel: a window capture listener that prevents the default.
    const dragCancel = (e: KeyboardEvent) => {
      if (e.key === 'Escape') e.preventDefault();
    };
    window.addEventListener('keydown', dragCancel, { capture: true });
    try {
      track.activeAnnotationId = 'a';
      document.body.dispatchEvent(key('Escape'));
      expect(track.activeAnnotationId).toBe('a');
    } finally {
      window.removeEventListener('keydown', dragCancel, { capture: true });
    }
  });

  it('Escape with NO selection falls through (two-press rule)', () => {
    const bubbleSpy = vi.fn();
    document.addEventListener('keydown', bubbleSpy);
    document.body.dispatchEvent(key('Escape'));
    expect(bubbleSpy).toHaveBeenCalled(); // NOT consumed
    document.removeEventListener('keydown', bubbleSpy);
  });

  it('boundary keys require editable (not consumed without it)', () => {
    track.activeAnnotationId = 'b';
    const bubbleSpy = vi.fn();
    document.addEventListener('keydown', bubbleSpy);
    document.body.dispatchEvent(key(']'));
    expect(track.annotations[1].start).toBe(2);
    expect(bubbleSpy).toHaveBeenCalled();
    document.removeEventListener('keydown', bubbleSpy);
  });

  it('boundary keys nudge ±10ms when editable', () => {
    track.editable = true;
    track.activeAnnotationId = 'b';
    document.body.dispatchEvent(key(']'));
    expect(track.annotations[1].start).toBeCloseTo(2.01);
    document.body.dispatchEvent(key('['));
    expect(track.annotations[1].start).toBeCloseTo(2.0);
  });

  it('Enter plays the active annotation', () => {
    const editor = document.createElement('daw-editor');
    document.body.appendChild(editor);
    editor.appendChild(track);
    const play = vi.fn();
    (editor as unknown as { play: unknown }).play = play;
    track.activeAnnotationId = 'a';
    document.body.dispatchEvent(key('Enter'));
    expect(play).toHaveBeenCalledWith(0, 2);
    editor.remove();
  });

  it('ignores key repeat and contentEditable targets', () => {
    document.body.dispatchEvent(key('ArrowDown', { repeat: true }));
    expect(track.activeAnnotationId).toBeNull();
    const editable = document.createElement('div');
    Object.defineProperty(editable, 'isContentEditable', { get: () => true });
    document.body.appendChild(editable);
    editable.dispatchEvent(key('ArrowDown'));
    expect(track.activeAnnotationId).toBeNull();
    editable.remove();
  });

  it('does nothing when keyboard-controls is off', () => {
    track.keyboardControls = false;
    document.body.dispatchEvent(key('ArrowDown'));
    expect(track.activeAnnotationId).toBeNull();
  });

  it('remapping via annotationShortcuts replaces defaults for that action only', () => {
    track.annotationShortcuts = { selectNext: { key: 'j' } };
    document.body.dispatchEvent(key('ArrowDown')); // no longer bound
    expect(track.activeAnnotationId).toBeNull();
    document.body.dispatchEvent(key('j'));
    expect(track.activeAnnotationId).toBe('a');
    document.body.dispatchEvent(key('ArrowUp')); // selectPrevious untouched
    expect(track.activeAnnotationId).toBe('b'); // wrapped backward from 'a'
    track.annotationShortcuts = null; // reset to defaults
    document.body.dispatchEvent(key('ArrowDown'));
    expect(track.activeAnnotationId).toBe('a');
  });

  it('a throwing shortcut action is caught, warned, and reported via daw-error', () => {
    track.activeAnnotationId = 'a';
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const errorSpy = vi.fn();
    document.addEventListener('daw-error', errorSpy);
    track.selectNext = () => {
      throw new Error('boom');
    };
    expect(() => document.body.dispatchEvent(key('ArrowDown'))).not.toThrow();
    expect(warnSpy).toHaveBeenCalled();
    expect(warnSpy.mock.calls[0][0]).toContain('Annotation shortcut failed');
    expect(errorSpy).toHaveBeenCalledTimes(1);
    const detail = (errorSpy.mock.calls[0][0] as CustomEvent).detail;
    expect(detail.operation).toBe('annotation-shortcut');
    expect(detail.key).toBe('ArrowDown');
    expect(detail.error).toBeInstanceOf(Error);
    document.removeEventListener('daw-error', errorSpy);
    warnSpy.mockRestore();
  });

  it('multi-track determinism: a consumed key acts on exactly the first-registered track', async () => {
    const track2 = document.createElement('daw-annotation-track') as DawAnnotationTrackElement;
    track2.keyboardControls = true;
    track2.innerHTML =
      '<daw-annotation id="c" start="0" end="2">C</daw-annotation>' +
      '<daw-annotation id="d" start="2" end="4">D</daw-annotation>';
    document.body.appendChild(track2);
    await flush();

    document.body.dispatchEvent(key('ArrowDown'));

    expect(track.activeAnnotationId).toBe('a');
    expect(track2.activeAnnotationId).toBeNull();

    track2.remove();
  });
});
