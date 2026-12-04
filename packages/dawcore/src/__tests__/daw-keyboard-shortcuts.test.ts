import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest';
import { probeListeners } from './helpers/listener-probe';

beforeAll(async () => {
  await import('../elements/daw-editor');
  await import('../elements/daw-keyboard-shortcuts');
});

describe('DawKeyboardShortcutsElement', () => {
  let editor: HTMLElement & Record<string, unknown>;
  let shortcuts: HTMLElement & Record<string, unknown>;

  beforeEach(() => {
    editor = document.createElement('daw-editor') as any;
    shortcuts = document.createElement('daw-keyboard-shortcuts') as any;
  });

  afterEach(() => {
    if (editor.parentNode) editor.parentNode.removeChild(editor);
  });

  describe('editor resolution', () => {
    it('finds parent daw-editor via closest()', () => {
      editor.appendChild(shortcuts);
      document.body.appendChild(editor);
      expect((shortcuts as any)._editor).toBe(editor);
      document.body.removeChild(editor);
    });

    it('warns when placed outside daw-editor', () => {
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
      document.body.appendChild(shortcuts);
      expect(warnSpy).toHaveBeenCalledWith(
        expect.stringContaining('must be placed inside a <daw-editor>')
      );
      document.body.removeChild(shortcuts);
      warnSpy.mockRestore();
    });

    it('clears editor ref on disconnect', () => {
      editor.appendChild(shortcuts);
      document.body.appendChild(editor);
      expect((shortcuts as any)._editor).not.toBeNull();
      document.body.removeChild(editor);
      expect((shortcuts as any)._editor).toBeNull();
    });
  });

  describe('shortcuts getter', () => {
    it('returns empty array when no presets enabled and no custom shortcuts', () => {
      editor.appendChild(shortcuts);
      document.body.appendChild(editor);
      expect((shortcuts as any).shortcuts).toEqual([]);
    });

    it('returns playback shortcuts when playback attribute set', () => {
      (shortcuts as any).playback = true;
      editor.appendChild(shortcuts);
      document.body.appendChild(editor);
      const result = (shortcuts as any).shortcuts;
      expect(result.length).toBe(3);
      expect(result.map((s: any) => s.description)).toEqual([
        'Play/Pause',
        'Stop',
        'Rewind to start',
      ]);
    });

    it('returns splitting shortcut when splitting attribute set', () => {
      (shortcuts as any).splitting = true;
      editor.appendChild(shortcuts);
      document.body.appendChild(editor);
      const result = (shortcuts as any).shortcuts;
      expect(result.length).toBe(1);
      expect(result[0].description).toBe('Split at playhead');
    });

    it('returns undo/redo shortcuts when undo attribute set', () => {
      (shortcuts as any).undo = true;
      editor.appendChild(shortcuts);
      document.body.appendChild(editor);
      const result = (shortcuts as any).shortcuts;
      // 4 entries: Ctrl+Z, Cmd+Z (undo), Ctrl+Shift+Z, Cmd+Shift+Z (redo)
      expect(result.length).toBe(4);
      const descriptions = result.map((s: any) => s.description);
      expect(descriptions.filter((d: string) => d === 'Undo')).toHaveLength(2);
      expect(descriptions.filter((d: string) => d === 'Redo')).toHaveLength(2);
    });

    it('includes custom shortcuts', () => {
      const action = vi.fn();
      (shortcuts as any).customShortcuts = [{ key: 'x', action, description: 'Custom' }];
      editor.appendChild(shortcuts);
      document.body.appendChild(editor);
      const result = (shortcuts as any).shortcuts;
      expect(result.length).toBe(1);
      expect(result[0].description).toBe('Custom');
    });

    it('combines presets and custom shortcuts', () => {
      (shortcuts as any).playback = true;
      (shortcuts as any).customShortcuts = [{ key: 'x', action: () => {}, description: 'Custom' }];
      editor.appendChild(shortcuts);
      document.body.appendChild(editor);
      const result = (shortcuts as any).shortcuts;
      expect(result.length).toBe(4); // 3 playback + 1 custom
    });

    it('returns only customShortcuts when editor is null', () => {
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
      (shortcuts as any).playback = true;
      (shortcuts as any).customShortcuts = [{ key: 'x', action: () => {}, description: 'Custom' }];
      document.body.appendChild(shortcuts); // no parent editor
      const result = (shortcuts as any).shortcuts;
      expect(result.length).toBe(1);
      expect(result[0].description).toBe('Custom');
      document.body.removeChild(shortcuts);
      warnSpy.mockRestore();
    });
  });

  describe('remapping', () => {
    it('respects playbackShortcuts remap', () => {
      (shortcuts as any).playback = true;
      (shortcuts as any).playbackShortcuts = {
        playPause: { key: 'p' },
      };
      editor.appendChild(shortcuts);
      document.body.appendChild(editor);
      const result = (shortcuts as any).shortcuts;
      expect(result[0].key).toBe('p');
      expect(result[0].description).toBe('Play/Pause');
    });

    it('respects splittingShortcuts remap', () => {
      (shortcuts as any).splitting = true;
      (shortcuts as any).splittingShortcuts = {
        splitAtPlayhead: { key: 'e', ctrlKey: true },
      };
      editor.appendChild(shortcuts);
      document.body.appendChild(editor);
      const result = (shortcuts as any).shortcuts;
      expect(result[0].key).toBe('e');
      expect(result[0].ctrlKey).toBe(true);
    });

    it('respects undoShortcuts remap with explicit ctrlKey', () => {
      (shortcuts as any).undo = true;
      (shortcuts as any).undoShortcuts = {
        undo: { key: 'z', ctrlKey: true },
      };
      editor.appendChild(shortcuts);
      document.body.appendChild(editor);
      const result = (shortcuts as any).shortcuts;
      // Explicit ctrlKey — no auto-expansion, just 1 undo + 2 redo
      const undos = result.filter((s: any) => s.description === 'Undo');
      expect(undos).toHaveLength(1);
      expect(undos[0].ctrlKey).toBe(true);
    });

    it('does not override user shiftKey on undo expansion', () => {
      (shortcuts as any).undo = true;
      (shortcuts as any).undoShortcuts = {
        undo: { key: 'y', shiftKey: true },
      };
      editor.appendChild(shortcuts);
      document.body.appendChild(editor);
      const result = (shortcuts as any).shortcuts;
      const undos = result.filter((s: any) => s.description === 'Undo');
      // Auto-expanded (no ctrlKey/metaKey), but shiftKey preserved from user
      expect(undos).toHaveLength(2);
      for (const u of undos) {
        expect(u.shiftKey).toBe(true);
      }
    });
  });

  // #823: the presets are core's bindings, the keys alone. The rule itself
  // (an unset Ctrl, Cmd or Alt must not be held) is the matcher's, so these
  // press real keys instead of reading `ctrlKey: false` off the bindings.
  describe('the presets are their keys alone (#823)', () => {
    const press = (key: string, init: KeyboardEventInit = {}) => {
      const event = new KeyboardEvent('keydown', {
        key,
        bubbles: true,
        cancelable: true,
        ...init,
      });
      document.body.dispatchEvent(event);
      return event;
    };

    /** The editor's methods the presets call, replaced by spies. */
    const spyOnEditor = () => {
      const spies = {
        togglePlayPause: vi.fn(),
        stop: vi.fn(),
        seekTo: vi.fn(),
        splitAtPlayhead: vi.fn(),
        undo: vi.fn(),
        redo: vi.fn(),
      };
      Object.assign(editor, spies);
      return spies;
    };

    beforeEach(() => {
      (shortcuts as any).playback = true;
      (shortcuts as any).splitting = true;
      (shortcuts as any).undo = true;
    });

    it('the keys alone run their actions (control)', () => {
      const spies = spyOnEditor();
      editor.appendChild(shortcuts);
      document.body.appendChild(editor);
      expect(press(' ').defaultPrevented).toBe(true);
      press('Escape');
      press('0');
      press('s');
      press('z', { ctrlKey: true });
      press('z', { metaKey: true });
      press('Z', { ctrlKey: true, shiftKey: true });
      expect(spies.togglePlayPause).toHaveBeenCalledTimes(1);
      expect(spies.stop).toHaveBeenCalledTimes(1);
      expect(spies.seekTo).toHaveBeenCalledWith(0);
      expect(spies.splitAtPlayhead).toHaveBeenCalledTimes(1);
      expect(spies.undo).toHaveBeenCalledTimes(2);
      expect(spies.redo).toHaveBeenCalledTimes(1);
    });

    it.each(['ctrlKey', 'metaKey', 'altKey'] as const)(
      'Space, Escape, 0 and S with %s run nothing and are left to the browser',
      (modifier) => {
        const spies = spyOnEditor();
        editor.appendChild(shortcuts);
        document.body.appendChild(editor);
        for (const key of [' ', 'Escape', '0', 's']) {
          expect(press(key, { [modifier]: true }).defaultPrevented).toBe(false);
        }
        expect(spies.togglePlayPause).not.toHaveBeenCalled();
        expect(spies.stop).not.toHaveBeenCalled();
        expect(spies.seekTo).not.toHaveBeenCalled();
        expect(spies.splitAtPlayhead).not.toHaveBeenCalled();
      }
    );

    it('Shift+Space and Shift+S run nothing', () => {
      const spies = spyOnEditor();
      editor.appendChild(shortcuts);
      document.body.appendChild(editor);
      press(' ', { shiftKey: true });
      press('S', { shiftKey: true });
      expect(spies.togglePlayPause).not.toHaveBeenCalled();
      expect(spies.splitAtPlayhead).not.toHaveBeenCalled();
    });

    it('a remapped binding is exact too: { key: "p" } does not run on Cmd+P', () => {
      const spies = spyOnEditor();
      (shortcuts as any).playbackShortcuts = { playPause: { key: 'p' } };
      editor.appendChild(shortcuts);
      document.body.appendChild(editor);
      expect(press('p', { metaKey: true }).defaultPrevented).toBe(false);
      expect(spies.togglePlayPause).not.toHaveBeenCalled();
      press('p');
      expect(spies.togglePlayPause).toHaveBeenCalledTimes(1);
      // The remap replaced the default: Space no longer plays.
      press(' ');
      expect(spies.togglePlayPause).toHaveBeenCalledTimes(1);
    });

    it('undo and redo run with nothing else held: not with Alt, not with Ctrl and Cmd', () => {
      const spies = spyOnEditor();
      editor.appendChild(shortcuts);
      document.body.appendChild(editor);
      press('z', { ctrlKey: true, altKey: true });
      press('z', { ctrlKey: true, metaKey: true });
      press('Z', { metaKey: true, shiftKey: true, altKey: true });
      expect(spies.undo).not.toHaveBeenCalled();
      expect(spies.redo).not.toHaveBeenCalled();
    });

    it('a remapped undo or redo that names neither Ctrl nor Cmd keeps its own Shift', () => {
      const spies = spyOnEditor();
      (shortcuts as any).undoShortcuts = { undo: { key: 'u' }, redo: { key: 'u' } };
      editor.appendChild(shortcuts);
      document.body.appendChild(editor);
      press('u', { ctrlKey: true });
      press('u', { metaKey: true });
      expect(spies.undo).toHaveBeenCalledTimes(2);
      expect(spies.redo).not.toHaveBeenCalled();
      press('U', { ctrlKey: true, shiftKey: true });
      press('U', { metaKey: true, shiftKey: true });
      expect(spies.undo).toHaveBeenCalledTimes(2);
      expect(spies.redo).toHaveBeenCalledTimes(2);
      // The key without Ctrl or Cmd is not the shortcut.
      press('u');
      expect(spies.undo).toHaveBeenCalledTimes(2);
    });

    it('null in a remap reads as not given', () => {
      const spies = spyOnEditor();
      (shortcuts as any).undoShortcuts = {
        undo: { key: 'u', ctrlKey: null, metaKey: null, shiftKey: null },
      };
      editor.appendChild(shortcuts);
      document.body.appendChild(editor);
      press('u', { metaKey: true });
      expect(spies.undo).toHaveBeenCalledTimes(1);
      press('U', { metaKey: true, shiftKey: true });
      expect(spies.undo).toHaveBeenCalledTimes(1);
    });

    it('a remapped Stop replaces Escape', () => {
      const spies = spyOnEditor();
      (shortcuts as any).playbackShortcuts = { stop: { key: 'x' } };
      editor.appendChild(shortcuts);
      document.body.appendChild(editor);
      press('Escape');
      expect(spies.stop).not.toHaveBeenCalled();
      press('x');
      expect(spies.stop).toHaveBeenCalledTimes(1);
    });

    it('a remap gives the key and its modifiers only: the default is still prevented', () => {
      spyOnEditor();
      (shortcuts as any).splittingShortcuts = {
        splitAtPlayhead: { key: 'k', preventDefault: false },
      };
      editor.appendChild(shortcuts);
      document.body.appendChild(editor);
      expect(press('k').defaultPrevented).toBe(true);
    });

    it("the page's custom shortcut on a preset's own key runs in its place", () => {
      const spies = spyOnEditor();
      const custom = vi.fn();
      const save = vi.fn();
      (shortcuts as any).customShortcuts = [
        { key: ' ', action: custom },
        { key: 's', metaKey: true, action: save },
      ];
      editor.appendChild(shortcuts);
      document.body.appendChild(editor);
      press(' ');
      expect(custom).toHaveBeenCalledTimes(1);
      expect(spies.togglePlayPause).not.toHaveBeenCalled();
      press('s', { metaKey: true });
      expect(save).toHaveBeenCalledTimes(1);
      expect(spies.splitAtPlayhead).not.toHaveBeenCalled();
      press('s');
      expect(spies.splitAtPlayhead).toHaveBeenCalledTimes(1);
    });
  });
});

describe('remap property cache invalidation (audit wave 4)', () => {
  it('assigning any remap property after the cache is warm invalidates it', () => {
    const editor = document.createElement('daw-editor') as any;
    const s = document.createElement('daw-keyboard-shortcuts') as any;
    editor.appendChild(s);
    document.body.appendChild(editor);

    for (const prop of [
      'playbackShortcuts',
      'splittingShortcuts',
      'undoShortcuts',
      'customShortcuts',
    ]) {
      void s.shortcuts; // warm the cache
      expect(s._cachedShortcuts).not.toBeNull();
      s[prop] = prop === 'customShortcuts' ? [] : {};
      expect(s._cachedShortcuts).toBeNull();
    }
    document.body.removeChild(editor);
  });

  it('customShortcuts assigned after a keydown has warmed the cache take effect', () => {
    const editor = document.createElement('daw-editor') as any;
    const s = document.createElement('daw-keyboard-shortcuts') as any;
    editor.appendChild(s);
    document.body.appendChild(editor);

    void s.shortcuts; // warmed (as any keydown would)
    const handler = vi.fn();
    s.customShortcuts = [{ key: 'd', handler }];

    const active = s.shortcuts as Array<{ key?: string }>;
    expect(active.some((sc) => sc.key === 'd')).toBe(true);
    document.body.removeChild(editor);
  });
});

describe('<daw-keyboard-shortcuts>: listeners of a connection (D8, #848)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = '';
  });

  it('its listeners go when it disconnects and come back on a reconnect', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const parent = document.createElement('daw-editor');
    document.body.appendChild(parent);
    const el = document.createElement('daw-keyboard-shortcuts');
    const onDocument = probeListeners(document);
    parent.appendChild(el);
    expect(onDocument.live()).toBe(1);
    el.remove();
    expect(onDocument.live()).toBe(0);
    parent.appendChild(el);
    expect(onDocument.live()).toBe(1);
    el.remove();
    expect(onDocument.live()).toBe(0);
  });
});
