// @vitest-environment happy-dom
import { describe, it, expect } from 'vitest';
import {
  annotationWidgetAction,
  annotationIndexAfter,
  annotationBoxName,
  annotationRowKey,
  annotationFocusAfterChange,
  annotationIdAfterChange,
  DEFAULT_ANNOTATION_WIDGET_LABEL,
} from '../annotations/widgetKeys';
import { DEFAULT_ANNOTATION_SHORTCUTS } from '../annotations/shortcuts';
import { remapBindings } from '../shortcuts';

function keydown(
  key: string,
  init: KeyboardEventInit & { repeat?: boolean } = {},
  target: Element = document.body
): KeyboardEvent {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init });
  Object.defineProperty(event, 'target', { value: target });
  return event;
}

const bindings = DEFAULT_ANNOTATION_SHORTCUTS;
const selectedState = { count: 3, index: 1, selected: true, editable: true };

describe('annotationWidgetAction', () => {
  it('maps the built-in keys to their actions', () => {
    const cases: Array<[string, string]> = [
      ['ArrowUp', 'selectPrevious'],
      ['ArrowLeft', 'selectPrevious'],
      ['ArrowDown', 'selectNext'],
      ['ArrowRight', 'selectNext'],
      ['Home', 'selectFirst'],
      ['End', 'selectLast'],
      ['Escape', 'clearSelection'],
      ['[', 'moveStartEarlier'],
      [']', 'moveStartLater'],
      ['{', 'moveEndEarlier'],
      ['}', 'moveEndLater'],
      ['Enter', 'playActive'],
    ];
    for (const [key, action] of cases) {
      expect(annotationWidgetAction(keydown(key), bindings, selectedState)).toBe(action);
    }
  });

  it('ignores a key that is not an annotation key, and a held key', () => {
    expect(annotationWidgetAction(keydown('a'), bindings, selectedState)).toBeNull();
    expect(
      annotationWidgetAction(keydown('ArrowDown', { repeat: true }), bindings, selectedState)
    ).toBeNull();
  });

  it('keeps a held key it does nothing with from scrolling, and only such a key', () => {
    const defaultPrevented = (key: string, target?: Element, state = selectedState) => {
      const event = keydown(key, { repeat: true }, target);
      annotationWidgetAction(event, bindings, state);
      return event.defaultPrevented;
    };
    expect(defaultPrevented('ArrowDown')).toBe(true);
    expect(defaultPrevented('Home')).toBe(true);
    // Not used by the widget, held or not.
    expect(defaultPrevented('PageDown')).toBe(false);
    expect(defaultPrevented('ArrowDown', document.createElement('input'))).toBe(false);
    expect(defaultPrevented('ArrowDown', undefined, { ...selectedState, count: 0 })).toBe(false);
  });

  it('ignores a key that belongs to an active IME composition (#1292)', () => {
    for (const key of ['Enter', 'Escape', 'ArrowDown']) {
      expect(
        annotationWidgetAction(keydown(key, { isComposing: true }), bindings, selectedState)
      ).toBeNull();
    }
  });

  it('ignores a key with Ctrl, Meta or Alt held', () => {
    expect(
      annotationWidgetAction(keydown('ArrowLeft', { metaKey: true }), bindings, selectedState)
    ).toBeNull();
    expect(
      annotationWidgetAction(keydown('[', { ctrlKey: true }), bindings, selectedState)
    ).toBeNull();
  });

  it('leaves a key to the focused field that owns it', () => {
    const field = document.createElement('input');
    document.body.append(field);
    try {
      expect(
        annotationWidgetAction(keydown('ArrowLeft', {}, field), bindings, selectedState)
      ).toBeNull();
      expect(
        annotationWidgetAction(keydown('Enter', {}, field), bindings, selectedState)
      ).toBeNull();
    } finally {
      field.remove();
    }
  });

  it('needs annotations for the selection keys', () => {
    const empty = { count: 0, index: -1, selected: false, editable: true };
    expect(annotationWidgetAction(keydown('ArrowDown'), bindings, empty)).toBeNull();
    expect(annotationWidgetAction(keydown('Home'), bindings, empty)).toBeNull();
  });

  it('moves from the Tab stop with nothing selected', () => {
    const unselected = { count: 3, index: 0, selected: false, editable: true };
    expect(annotationWidgetAction(keydown('ArrowDown'), bindings, unselected)).toBe('selectNext');
  });

  it('deselects only when an annotation is selected', () => {
    const unselected = { count: 3, index: 0, selected: false, editable: true };
    expect(annotationWidgetAction(keydown('Escape'), bindings, unselected)).toBeNull();
  });

  it('needs a selection and editable for the boundary keys', () => {
    const notEditable = { ...selectedState, editable: false };
    const unselected = { ...selectedState, selected: false };
    for (const key of ['[', ']', '{', '}']) {
      expect(annotationWidgetAction(keydown(key), bindings, notEditable)).toBeNull();
      expect(annotationWidgetAction(keydown(key), bindings, unselected)).toBeNull();
    }
  });

  it('plays the annotation at the Tab stop, selected or not', () => {
    const unselected = { count: 3, index: 2, selected: false, editable: false };
    expect(annotationWidgetAction(keydown('Enter'), bindings, unselected)).toBe('playActive');
    const none = { count: 0, index: -1, selected: false, editable: false };
    expect(annotationWidgetAction(keydown('Enter'), bindings, none)).toBeNull();
  });

  it('reads a remap', () => {
    const remapped = remapBindings(DEFAULT_ANNOTATION_SHORTCUTS, {
      moveStartEarlier: { key: ',' },
    });
    expect(annotationWidgetAction(keydown(','), remapped, selectedState)).toBe('moveStartEarlier');
    expect(annotationWidgetAction(keydown('['), remapped, selectedState)).toBeNull();
  });
});

describe('annotationIndexAfter', () => {
  it('moves and wraps from the selected annotation', () => {
    expect(annotationIndexAfter('selectNext', 3, 1, true)).toBe(2);
    expect(annotationIndexAfter('selectNext', 3, 2, true)).toBe(0);
    expect(annotationIndexAfter('selectPrevious', 3, 1, true)).toBe(0);
    expect(annotationIndexAfter('selectPrevious', 3, 0, true)).toBe(2);
    expect(annotationIndexAfter('selectFirst', 3, 1, true)).toBe(0);
    expect(annotationIndexAfter('selectLast', 3, 1, true)).toBe(2);
  });

  // A native listbox with nothing selected: the first ArrowDown selects the
  // focused option, not the one after it.
  it('with nothing selected, next and previous select the annotation at the Tab stop', () => {
    expect(annotationIndexAfter('selectNext', 3, 0, false)).toBe(0);
    expect(annotationIndexAfter('selectPrevious', 3, 0, false)).toBe(0);
    expect(annotationIndexAfter('selectNext', 3, 2, false)).toBe(2);
    expect(annotationIndexAfter('selectFirst', 3, 2, false)).toBe(0);
    expect(annotationIndexAfter('selectLast', 3, 0, false)).toBe(2);
  });

  it('starts at the first (next) or the last (previous) from no annotation', () => {
    expect(annotationIndexAfter('selectNext', 3, -1, false)).toBe(0);
    expect(annotationIndexAfter('selectPrevious', 3, -1, false)).toBe(2);
  });

  it('is null with no annotations and for an action that does not move', () => {
    expect(annotationIndexAfter('selectNext', 0, -1, false)).toBeNull();
    expect(annotationIndexAfter('playActive', 3, 1, true)).toBeNull();
    expect(annotationIndexAfter('clearSelection', 3, 1, true)).toBeNull();
  });
});

describe('annotationBoxName', () => {
  it('is the label and the time range', () => {
    expect(annotationBoxName('Intro', 1, 3.5)).toBe('Intro 0:01.000–0:03.500');
  });

  it('is the time range alone for an empty or blank label', () => {
    expect(annotationBoxName('', 1, 3.5)).toBe('0:01.000–0:03.500');
    expect(annotationBoxName('  ', 1, 3.5)).toBe('0:01.000–0:03.500');
  });
});

describe('annotationRowKey', () => {
  it('enters a row with F2 and leaves an entered row with Escape', () => {
    expect(annotationRowKey(keydown('F2'), false)).toBe('enter');
    expect(annotationRowKey(keydown('Escape'), true)).toBe('leave');
  });

  it('does nothing else', () => {
    expect(annotationRowKey(keydown('F2'), true)).toBeNull();
    expect(annotationRowKey(keydown('Escape'), false)).toBeNull();
    expect(annotationRowKey(keydown('Enter'), false)).toBeNull();
    expect(annotationRowKey(keydown('F2', { shiftKey: true }), false)).toBeNull();
  });

  it('ignores keys that belong to an active IME composition (#1292)', () => {
    expect(annotationRowKey(keydown('Escape', { isComposing: true }), true)).toBeNull();
    const legacyEscape = keydown('Escape');
    Object.defineProperty(legacyEscape, 'keyCode', { value: 229 });
    expect(annotationRowKey(legacyEscape, true)).toBeNull();
  });
});

describe('DEFAULT_ANNOTATION_WIDGET_LABEL', () => {
  it('is the English name of the lane and the list', () => {
    expect(DEFAULT_ANNOTATION_WIDGET_LABEL).toBe('Annotations');
  });
});

describe('annotationIdAfterChange', () => {
  it('keeps an id the annotations after the change still hold, also when it was renamed (a swap)', () => {
    const swap = new Map([
      ['a', 'b'],
      ['b', 'a'],
    ]);
    expect(annotationIdAfterChange('a', ['b', 'a'], swap)).toBe('a');
  });

  it('follows the rename of an id that is gone', () => {
    expect(annotationIdAfterChange('a', ['b'], new Map([['a', 'b']]))).toBe('b');
  });

  it('keeps the id of a framework node reuse that is still listed', () => {
    // [a, b, c] with a deleted by index keys: N1.id = b, N2.id = c, N3 removed.
    const reuse = new Map([
      ['a', 'b'],
      ['b', 'c'],
    ]);
    expect(annotationIdAfterChange('b', ['b', 'c'], reuse)).toBe('b');
    expect(annotationIdAfterChange('a', ['b', 'c'], reuse)).toBe('b');
  });

  it('is undefined for an id that is gone and was not renamed', () => {
    expect(annotationIdAfterChange('a', ['b'], new Map())).toBeUndefined();
  });
});

describe('annotationFocusAfterChange', () => {
  const removed = (id: string) => ({ id, removed: true });

  it('is the next annotation that is still there', () => {
    expect(annotationFocusAfterChange('b', ['a', 'b', 'c'], ['a', 'c'])).toEqual(removed('c'));
  });

  it('skips the next ones removed with it', () => {
    expect(annotationFocusAfterChange('b', ['a', 'b', 'c', 'd'], ['a', 'd'])).toEqual(removed('d'));
  });

  it('is the nearest before it when nothing after it is left', () => {
    expect(annotationFocusAfterChange('c', ['a', 'b', 'c'], ['a', 'b'])).toEqual(removed('b'));
    expect(annotationFocusAfterChange('b', ['a', 'b', 'c'], ['a'])).toEqual(removed('a'));
  });

  it('is null when none is left, or the id was not there or is still there', () => {
    expect(annotationFocusAfterChange('a', ['a'], [])).toBeNull();
    expect(annotationFocusAfterChange('x', ['a', 'b'], ['a', 'b'])).toBeNull();
    expect(annotationFocusAfterChange('a', ['a', 'b'], ['a', 'b'])).toBeNull();
  });

  it('keeps focus on a renamed annotation, under its new id', () => {
    const renamed = new Map([['b', 'b2']]);
    expect(annotationFocusAfterChange('b', ['a', 'b'], ['a', 'b2'], renamed)).toEqual({
      id: 'b2',
      removed: false,
    });
  });

  it('keeps focus on an id that is still there when ids are swapped', () => {
    const swap = new Map([
      ['a', 'b'],
      ['b', 'a'],
    ]);
    expect(annotationFocusAfterChange('a', ['a', 'b'], ['b', 'a'], swap)).toBeNull();
  });

  it('finds a neighbour renamed in the same change under its new id', () => {
    const renamed = new Map([['c', 'c2']]);
    expect(annotationFocusAfterChange('b', ['a', 'b', 'c'], ['a', 'c2'], renamed)).toEqual(
      removed('c2')
    );
  });
});
