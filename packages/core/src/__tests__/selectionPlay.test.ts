import { describe, it, expect } from 'vitest';
import { isSelectionPlay } from '../selectionPlay';

const selection = { selectionStart: 2, selectionEnd: 6 };

describe('isSelectionPlay', () => {
  it.each([
    ['the whole selection', 2, 6, true],
    ['from inside it to its end', 4, 6, true],
    ['times a rounding step off', 2 - 1e-9, 6 + 1e-9, true],
    ['from before it', 1, 6, false],
    ['from its end', 6, 6, false],
    ['to before its end', 2, 5, false],
    ['to past its end', 2, 7, false],
    ['no end', 2, undefined, false],
  ])('%s', (_name, start, end, expected) => {
    expect(isSelectionPlay({ start, end, ...selection })).toBe(expected);
  });

  it('is false with no range highlighted', () => {
    expect(isSelectionPlay({ start: 2, end: 2, selectionStart: 2, selectionEnd: 2 })).toBe(false);
    expect(isSelectionPlay({ start: 0, end: 0, selectionStart: 0, selectionEnd: 0 })).toBe(false);
  });
});
