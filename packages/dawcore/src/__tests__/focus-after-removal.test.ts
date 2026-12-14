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
});
