// @vitest-environment happy-dom
import { describe, it, expect, vi } from 'vitest';
import {
  DEFAULT_PLAYBACK_SHORTCUTS,
  DEFAULT_SPLITTING_SHORTCUTS,
  DEFAULT_UNDO_SHORTCUTS,
  bindShortcuts,
  keyBindingOf,
} from '../shortcuts';
import { DEFAULT_ANNOTATION_SHORTCUTS } from '../annotations/shortcuts';
import { handleKeyboardEvent, matchesKeyBinding } from '../keyboard';
import type { KeyBinding } from '../keyboard';

const ev = (key: string, init: KeyboardEventInit = {}) =>
  new KeyboardEvent('keydown', { key, bubbles: true, ...init });

const matchesAny = (bindings: readonly KeyBinding[], event: KeyboardEvent) =>
  bindings.some((binding) => matchesKeyBinding(event, binding));

const MODIFIERS = ['ctrlKey', 'metaKey', 'altKey'] as const;

describe('the built-in bindings (#823)', () => {
  // Every built-in binding that names no Ctrl/Cmd/Alt is the key alone:
  // Cmd+S is the browser's Save, Ctrl+0 its zoom reset, Cmd+ArrowLeft Back.
  const plain: Array<[string, readonly KeyBinding[], string]> = [
    ['playPause', DEFAULT_PLAYBACK_SHORTCUTS.playPause, ' '],
    ['stop', DEFAULT_PLAYBACK_SHORTCUTS.stop, 'Escape'],
    ['rewindToStart', DEFAULT_PLAYBACK_SHORTCUTS.rewindToStart, '0'],
    ['splitAtPlayhead', DEFAULT_SPLITTING_SHORTCUTS.splitAtPlayhead, 's'],
    ...Object.entries(DEFAULT_ANNOTATION_SHORTCUTS).flatMap(([name, bindings]) =>
      bindings.map((binding): [string, readonly KeyBinding[], string] => [
        name,
        [binding],
        binding.key,
      ])
    ),
  ];

  it.each(plain)(
    '%s runs on its key alone and with no Ctrl, Cmd or Alt',
    (_name, bindings, key) => {
      expect(matchesAny(bindings, ev(key))).toBe(true);
      for (const modifier of MODIFIERS) {
        expect(matchesAny(bindings, ev(key, { [modifier]: true }))).toBe(false);
      }
    }
  );

  it('Space and S refuse Shift', () => {
    expect(matchesAny(DEFAULT_PLAYBACK_SHORTCUTS.playPause, ev(' ', { shiftKey: true }))).toBe(
      false
    );
    expect(
      matchesAny(DEFAULT_SPLITTING_SHORTCUTS.splitAtPlayhead, ev('S', { shiftKey: true }))
    ).toBe(false);
  });

  it('undo is Ctrl+Z or Cmd+Z, redo the same with Shift, and nothing else', () => {
    const { undo, redo } = DEFAULT_UNDO_SHORTCUTS;
    expect(matchesAny(undo, ev('z', { ctrlKey: true }))).toBe(true);
    expect(matchesAny(undo, ev('z', { metaKey: true }))).toBe(true);
    expect(matchesAny(undo, ev('z'))).toBe(false);
    expect(matchesAny(undo, ev('Z', { metaKey: true, shiftKey: true }))).toBe(false);
    expect(matchesAny(undo, ev('Z', { ctrlKey: true, shiftKey: true }))).toBe(false);
    expect(matchesAny(undo, ev('z', { ctrlKey: true, altKey: true }))).toBe(false);
    expect(matchesAny(redo, ev('Z', { ctrlKey: true, shiftKey: true }))).toBe(true);
    expect(matchesAny(redo, ev('Z', { metaKey: true, shiftKey: true }))).toBe(true);
    expect(matchesAny(redo, ev('z', { metaKey: true }))).toBe(false);
  });
});

describe('bindShortcuts', () => {
  it('makes one shortcut per binding of each action that has a handler', () => {
    const undo = vi.fn();
    const shortcuts = bindShortcuts(DEFAULT_UNDO_SHORTCUTS, {
      undo: { action: undo, description: 'Undo' },
    });
    expect(shortcuts).toEqual([
      { key: 'z', ctrlKey: true, shiftKey: false, action: undo, description: 'Undo' },
      { key: 'z', metaKey: true, shiftKey: false, action: undo, description: 'Undo' },
    ]);
  });

  it('leaves out a description that was not given, and does not change the bindings', () => {
    const before = JSON.stringify(DEFAULT_PLAYBACK_SHORTCUTS);
    const stop = vi.fn();
    const [shortcut] = bindShortcuts(DEFAULT_PLAYBACK_SHORTCUTS, { stop: { action: stop } });
    expect(shortcut).toEqual({ key: 'Escape', action: stop });
    expect('description' in shortcut).toBe(false);
    expect(shortcut).not.toBe(DEFAULT_PLAYBACK_SHORTCUTS.stop[0]);
    expect(JSON.stringify(DEFAULT_PLAYBACK_SHORTCUTS)).toBe(before);
  });

  it('its shortcuts run through handleKeyboardEvent', () => {
    const split = vi.fn();
    const shortcuts = bindShortcuts(DEFAULT_SPLITTING_SHORTCUTS, {
      splitAtPlayhead: { action: split },
    });
    const withMeta = ev('s', { metaKey: true });
    Object.defineProperty(withMeta, 'target', { value: document.body });
    handleKeyboardEvent(withMeta, shortcuts, true);
    expect(split).not.toHaveBeenCalled();
    expect(withMeta.defaultPrevented).toBe(false);

    const alone = ev('s', { cancelable: true });
    Object.defineProperty(alone, 'target', { value: document.body });
    handleKeyboardEvent(alone, shortcuts, true);
    expect(split).toHaveBeenCalledTimes(1);
    expect(alone.defaultPrevented).toBe(true);
  });
});

describe('the default sets are shared, so they are frozen', () => {
  it.each([
    ['playback', DEFAULT_PLAYBACK_SHORTCUTS],
    ['splitting', DEFAULT_SPLITTING_SHORTCUTS],
    ['undo', DEFAULT_UNDO_SHORTCUTS],
  ] as const)('the %s set, its lists and its bindings', (_name, set) => {
    expect(Object.isFrozen(set)).toBe(true);
    for (const list of Object.values(set) as (readonly KeyBinding[])[]) {
      expect(Object.isFrozen(list)).toBe(true);
      for (const binding of list) expect(Object.isFrozen(binding)).toBe(true);
    }
  });
});

describe('keyBindingOf', () => {
  it('keeps the key and the modifiers that are given, and nothing else', () => {
    const loose = {
      key: 'k',
      ctrlKey: true,
      shiftKey: false,
      metaKey: null,
      preventDefault: false,
      action: () => {},
    } as unknown as KeyBinding;
    expect(keyBindingOf(loose)).toEqual({ key: 'k', ctrlKey: true, shiftKey: false });
  });

  it('a shortcut made by bindShortcuts carries no field of the binding but those', () => {
    const action = vi.fn();
    const loose = { key: 'k', preventDefault: false, extra: 1 } as unknown as KeyBinding;
    const [shortcut] = bindShortcuts({ go: [loose] }, { go: { action } });
    expect(shortcut).toEqual({ key: 'k', action });
    const event = ev('k', { cancelable: true });
    handleKeyboardEvent(event, [shortcut], true);
    expect(event.defaultPrevented).toBe(true);
  });
});
