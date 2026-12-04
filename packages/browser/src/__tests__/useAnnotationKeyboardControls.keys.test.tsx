// @vitest-environment jsdom
// Which keys useAnnotationKeyboardControls holds: only those that apply now,
// and the app's reserved combinations before them (#823).
import { describe, it, expect, vi, afterEach } from 'vitest';
import { cleanup, renderHook } from '@testing-library/react';
import { createAnnotationStore } from '@waveform-playlist/core';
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
      samplesPerPixel: 1000,
      sampleRate: 44100,
      ...overrides,
    })
  );
  const keys = () => view.result.current.shortcuts.map((shortcut) => shortcut.key);
  return { keys, onActiveAnnotationChange };
}

function press(key: string): KeyboardEvent {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
  window.dispatchEvent(event);
  return event;
}

const SELECTION = ['ArrowUp', 'ArrowLeft', 'ArrowDown', 'ArrowRight', 'Home', 'End'];
const WITH_ONE_SELECTED = ['Escape', '[', ']', '{', '}', 'Enter'];

describe('useAnnotationKeyboardControls: the keys that apply now', () => {
  it('with an annotation selected: every key', () => {
    expect(setup().keys()).toEqual([...SELECTION, ...WITH_ONE_SELECTED]);
  });

  it('with none selected: the selection keys only', () => {
    const { keys } = setup({ activeAnnotationId: null });
    expect(keys()).toEqual(SELECTION);
    expect(press('Enter').defaultPrevented).toBe(false);
    expect(press('Escape').defaultPrevented).toBe(false);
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

  it('enabled: false listens for nothing and still returns the keys', () => {
    const { keys, onActiveAnnotationChange } = setup({ enabled: false });
    expect(keys()).toEqual([...SELECTION, ...WITH_ONE_SELECTED]);
    expect(press('ArrowDown').defaultPrevented).toBe(false);
    expect(onActiveAnnotationChange).not.toHaveBeenCalled();
  });
});
