import { describe, it, expect } from 'vitest';
import { beginFocusBatch, decideFocus, NO_ID_CHANGE } from '../annotations/focus-after-removal';

const swap = {
  renamed: new Map([
    ['a', 'b'],
    ['b', 'a'],
  ]),
  removed: new Set<string>(),
};

describe('decideFocus: ids held follow core rule (annotationIdAfterChange)', () => {
  it('a swap keeps focus and the memory on their ids', () => {
    const batch = beginFocusBatch(['a', 'b', 'c'], 'a', 'a', 'a');
    if (!batch) throw new Error('no batch');
    const decided = decideFocus(batch, swap, ['b', 'a', 'c']);
    expect(decided.focus).toBeNull();
    expect(decided.memory).toBe('a');
    expect(decided.batch.focusedId).toBe('a');
  });

  it('a rename of a focused id that is gone moves focus to the new id', () => {
    const batch = beginFocusBatch(['a', 'b'], 'a', 'a', 'a');
    if (!batch) throw new Error('no batch');
    const change = { renamed: new Map([['a', 'x']]), removed: new Set<string>() };
    const decided = decideFocus(batch, change, ['x', 'b']);
    expect(decided.focus).toBe('x');
    expect(decided.memory).toBe('x');
  });

  it('node reuse that deletes a (renames only, as a track reports it): focus on b stays on b, focus on a moves to b', () => {
    const reuse = {
      renamed: new Map([
        ['a', 'b'],
        ['b', 'c'],
      ]),
      removed: new Set<string>(),
    };
    const onB = beginFocusBatch(['a', 'b', 'c'], 'b', null, null);
    const onA = beginFocusBatch(['a', 'b', 'c'], 'a', null, null);
    if (!onB || !onA) throw new Error('no batch');
    expect(decideFocus(onB, reuse, ['b', 'c']).focus).toBeNull();
    expect(decideFocus(onA, reuse, ['b', 'c']).focus).toBe('b');
  });

  it('an insert by index keys and then a removal of the focused item: focus goes to its neighbour', () => {
    const batch = beginFocusBatch(['a', 'b'], 'b', null, null);
    if (!batch) throw new Error('no batch');
    const insert = {
      renamed: new Map([
        ['a', 'x'],
        ['b', 'a'],
      ]),
      removed: new Set<string>(),
    };
    const first = decideFocus(batch, insert, ['x', 'a', 'b']);
    expect(first.focus).toBeNull();
    const second = decideFocus(first.batch, NO_ID_CHANGE, ['x', 'a']);
    expect(second.focus).toBe('a');
    expect(second.memory).toBe('a');
  });

  it('the same, then a further change in the batch: focus stays on the neighbour', () => {
    const batch = beginFocusBatch(['a', 'b', 'c', 'd'], 'd', null, null);
    if (!batch) throw new Error('no batch');
    const insert = {
      renamed: new Map([
        ['a', 'x'],
        ['b', 'a'],
        ['c', 'b'],
        ['d', 'c'],
      ]),
      removed: new Set<string>(),
    };
    const first = decideFocus(batch, insert, ['x', 'a', 'b', 'c', 'd']);
    const second = decideFocus(first.batch, NO_ID_CHANGE, ['x', 'a', 'b', 'c']);
    expect(second.focus).toBe('c');
    const rename = { renamed: new Map([['x', 'y']]), removed: new Set<string>() };
    const third = decideFocus(second.batch, rename, ['y', 'a', 'b', 'c']);
    expect(third.focus).toBe('c');
    expect(third.memory).toBe('c');
  });

  it('an insert in the middle by index keys, then the focused item and its old neighbour removed: the inserted one', () => {
    const batch = beginFocusBatch(['a', 'b', 'c'], 'c', null, null);
    if (!batch) throw new Error('no batch');
    const insert = {
      renamed: new Map([
        ['b', 'y'],
        ['c', 'b'],
      ]),
      removed: new Set<string>(),
    };
    const first = decideFocus(batch, insert, ['a', 'y', 'b', 'c']);
    const second = decideFocus(first.batch, NO_ID_CHANGE, ['a', 'y']);
    expect(second.focus).toBe('y');
  });

  it('items added in the batch are neighbours: an insert at the front, then the focused middle item removed', () => {
    const batch = beginFocusBatch(['a', 'b', 'c'], 'b', null, null);
    if (!batch) throw new Error('no batch');
    const insert = {
      renamed: new Map([
        ['a', 'x'],
        ['b', 'a'],
        ['c', 'b'],
      ]),
      removed: new Set<string>(),
    };
    const first = decideFocus(batch, insert, ['x', 'a', 'b', 'c']);
    const second = decideFocus(first.batch, NO_ID_CHANGE, ['x', 'a', 'c']);
    expect(second.focus).toBe('c');
  });

  it('items added in the batch are neighbours: an add with no renames, then the focused item removed', () => {
    const batch = beginFocusBatch(['a', 'b'], 'b', null, null);
    if (!batch) throw new Error('no batch');
    const first = decideFocus(batch, NO_ID_CHANGE, ['a', 'y', 'b']);
    const second = decideFocus(first.batch, NO_ID_CHANGE, ['a', 'y']);
    expect(second.focus).toBe('y');
  });
});
