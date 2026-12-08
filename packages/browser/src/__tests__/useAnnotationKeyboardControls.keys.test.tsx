// @vitest-environment jsdom
// Which keys useAnnotationKeyboardControls holds: only those that apply now,
// and the app's reserved combinations before them (#823). The keys are the
// widget's (#723): `press` dispatches on an element that forwards to the
// returned `onKeyDown`, as a lane or a list does.
import { describe, it, expect, vi, afterEach } from 'vitest';
import { cleanup, renderHook } from '@testing-library/react';
import { createAnnotationStore, registerShortcutsFirst } from '@waveform-playlist/core';
import type { AnnotationData, AnnotationStore } from '@waveform-playlist/core';
import { useAnnotationKeyboardControls } from '../hooks/useAnnotationKeyboardControls';

const ANNOTATIONS = [
  { id: 'a', start: 0, end: 1, lines: ['one'] },
  { id: 'b', start: 1, end: 2, lines: ['two'] },
];

afterEach(cleanup);

function setup(overrides: Record<string, unknown> = {}) {
  const onActiveAnnotationChange = vi.fn();
  const view = renderHook(() =>
    useAnnotationKeyboardControls({
      store: createAnnotationStore(ANNOTATIONS),
      activeAnnotationId: 'a',
      onActiveAnnotationChange,
      duration: 10,
      linkEndpoints: false,
      editable: true,
      samplesPerPixel: 1000,
      sampleRate: 44100,
      ...overrides,
    })
  );
  const keys = () => view.result.current.shortcuts.map((shortcut) => shortcut.key);
  widget.onkeydown = (event) => view.result.current.onKeyDown(event);
  return { keys, onActiveAnnotationChange, view };
}

const widget = document.createElement('div');
document.body.append(widget);

function press(key: string): KeyboardEvent {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
  widget.dispatchEvent(event);
  return event;
}

const SELECTION = ['ArrowUp', 'ArrowLeft', 'ArrowDown', 'ArrowRight', 'Home', 'End'];
const WITH_ONE_SELECTED = ['Escape', '[', ']', '{', '}', 'Enter'];

describe('useAnnotationKeyboardControls: the keys that apply now', () => {
  it('with an annotation selected: every key', () => {
    expect(setup().keys()).toEqual([...SELECTION, ...WITH_ONE_SELECTED]);
  });

  it('with none selected: the selection keys only; Escape is left alone', () => {
    const { keys } = setup({ activeAnnotationId: null });
    expect(keys()).toEqual(SELECTION);
    expect(press('Escape').defaultPrevented).toBe(false);
    expect(press('[').defaultPrevented).toBe(false);
  });

  it('with none selected, Enter plays the annotation at the Tab stop (the first)', () => {
    const onPlay = vi.fn();
    const { view } = setup({ activeAnnotationId: null, onPlay });
    expect(view.result.current.tabStopId).toBe('a');
    expect(press('Enter').defaultPrevented).toBe(true);
    expect(onPlay).toHaveBeenCalledWith(ANNOTATIONS[0]);
  });

  it('Enter hands onPlay the annotation (#1085)', () => {
    const onPlay = vi.fn();
    setup({ activeAnnotationId: 'b', onPlay });
    press('Enter');
    expect(onPlay).toHaveBeenCalledTimes(1);
    expect(onPlay).toHaveBeenCalledWith(ANNOTATIONS[1]);
  });

  it('without onPlay, Enter selects the annotation at the Tab stop', () => {
    const { onActiveAnnotationChange } = setup({ activeAnnotationId: null });
    press('Enter');
    expect(onActiveAnnotationChange).toHaveBeenCalledWith('a');
  });

  it('the boundary keys need editable, in the widget and in the returned list', () => {
    const store = createAnnotationStore(ANNOTATIONS);
    const before = store.getAnnotations();
    const { keys } = setup({ store, editable: false });
    expect(keys()).toEqual([...SELECTION, 'Escape', 'Enter']);
    expect(press('[').defaultPrevented).toBe(false);
    expect(store.getAnnotations()).toBe(before);
  });

  it("a key on the window does nothing: the keys are the widget's", () => {
    const { onActiveAnnotationChange } = setup();
    const event = new KeyboardEvent('keydown', {
      key: 'ArrowDown',
      bubbles: true,
      cancelable: true,
    });
    window.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
    expect(onActiveAnnotationChange).not.toHaveBeenCalled();
  });

  it('an active id that is not in the list is no selection', () => {
    expect(setup({ activeAnnotationId: 'gone' }).keys()).toEqual(SELECTION);
  });

  it('without a change callback: no selection keys and no Escape', () => {
    const { keys } = setup({ onActiveAnnotationChange: undefined });
    expect(keys()).toEqual(['[', ']', '{', '}', 'Enter']);
    expect(press('ArrowRight').defaultPrevented).toBe(false);
  });

  it('with no annotations: no key', () => {
    const { keys } = setup({ store: createAnnotationStore([]), activeAnnotationId: null });
    expect(keys()).toEqual([]);
    expect(press('ArrowRight').defaultPrevented).toBe(false);
  });

  it('a reserved combination is left alone, and is not among the returned shortcuts', () => {
    const { keys, onActiveAnnotationChange } = setup({ reservedBindings: [{ key: 'ArrowRight' }] });
    expect(keys()).toEqual([...SELECTION, ...WITH_ONE_SELECTED]);
    expect(press('ArrowRight').defaultPrevented).toBe(false);
    expect(onActiveAnnotationChange).not.toHaveBeenCalled();
    expect(press('ArrowDown').defaultPrevented).toBe(true);
    expect(onActiveAnnotationChange).toHaveBeenCalledWith('b');
  });

  it('a key a registered <KeyboardShortcuts> check takes first is left alone', () => {
    const off = registerShortcutsFirst((event) => event.key === 'ArrowDown');
    try {
      const { onActiveAnnotationChange } = setup();
      expect(press('ArrowDown').defaultPrevented).toBe(false);
      expect(onActiveAnnotationChange).not.toHaveBeenCalled();
    } finally {
      off();
    }
  });
});

describe('useAnnotationKeyboardControls: a boundary key the rules refuse (#960)', () => {
  it('changes nothing and warns, instead of throwing out of the key handler', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    // An app's own store that does not check its list: b and c overlap, which
    // a key on a does not mend.
    let list: readonly AnnotationData[] = [
      { id: 'a', start: 0, end: 1, lines: ['one'] },
      { id: 'b', start: 2, end: 3, lines: ['two'] },
      { id: 'c', start: 2.5, end: 4, lines: ['three'] },
    ];
    const update = vi.fn((fn: (c: readonly AnnotationData[]) => readonly AnnotationData[]) => {
      list = fn(list);
    });
    const store = {
      getAnnotations: () => list,
      subscribe: () => () => {},
      set: (next: readonly AnnotationData[]) => {
        list = next;
      },
      update,
    } as unknown as AnnotationStore;
    const before = list;
    setup({ store, activeAnnotationId: 'a' });
    expect(() => press('}')).not.toThrow();
    expect(list).toBe(before);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0][0])).toMatch(
      /^\[waveform-playlist\] annotations "b" .* and "c" .* overlap; .* The change is refused\.$/
    );
    warn.mockRestore();
  });
});

describe('useAnnotationKeyboardControls: a tick-based annotation (#960)', () => {
  it('a boundary key does not move it: one warning, and the store keeps its list', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const store = createAnnotationStore([
      { id: 'a', start: 0, end: 1, startTick: 0, endTick: 960, lines: ['one'] },
      { id: 'b', start: 2, end: 3, startTick: 1920, endTick: 2880, lines: ['two'] },
    ]);
    const before = store.getAnnotations();
    setup({ store, activeAnnotationId: 'a' });
    press('}');
    expect(store.getAnnotations()).toBe(before);
    expect(warn.mock.calls.map((c) => String(c[0]))).toEqual([
      '[waveform-playlist] annotation "a" is tick-based: the React editor edits seconds-based ' +
        'annotations only. The change is refused.',
    ]);
    warn.mockRestore();
  });
});
