import { describe, it, expect } from 'vitest';
import {
  isClickRange,
  isSelectionPlay,
  newSelectionPlayEnd,
  storedSelection,
  selectionOrCursorPlay,
} from '../selectionPlay';

const selection = { selectionStart: 2, selectionEnd: 6 };

describe('isClickRange', () => {
  it.each([
    [4, 4, true],
    [4, 4.08, true],
    [4, 4.2, false],
    [0, 0.1, false],
  ])('%d to %d: %s', (start, end, expected) => {
    expect(isClickRange({ start, end })).toBe(expected);
  });
});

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

describe('storedSelection', () => {
  it.each([
    ['in order', 1, 3, { start: 1, end: 3 }],
    ['the wrong way round', 3, 1, { start: 1, end: 3 }],
    ['a start before 0', -2, 3, { start: 0, end: 3 }],
    ['both before 0', -2, -1, { start: 0, end: 0 }],
    ['an end without limit', 2, Infinity, null],
    ['a start before any limit', -Infinity, 3, null],
    ['a NaN start', NaN, 3, null],
    ['a NaN end', 3, NaN, null],
    ['both without limit', Infinity, Infinity, null],
    ['a start without limit', Infinity, 3, null],
  ])('%s', (_name, start, end, expected) => {
    expect(storedSelection(start, end)).toEqual(expected);
  });

  it('refuses a value from plain JavaScript that is no number', () => {
    expect(storedSelection(undefined as unknown as number, 2)).toBeNull();
    expect(storedSelection(1, 'abc' as unknown as number)).toBeNull();
  });
});

describe('newSelectionPlayEnd', () => {
  it.each([
    ['a range', 1, 3, false, 3],
    ['a range while looping', 1, 3, true, undefined],
    ['a collapsed one', 2, 2, false, undefined],
  ])('%s', (_name, start, end, isLooping, expected) => {
    expect(newSelectionPlayEnd({ start, end }, isLooping)).toBe(expected);
  });
});

describe('selectionOrCursorPlay', () => {
  it.each([
    ['before the range', 1, false, { start: 2, end: 6 }],
    ['at its start', 2, false, { start: 2, end: 6 }],
    ['inside it', 4, false, { start: 4, end: 6 }],
    ['at its end', 6, false, { start: 2, end: 6 }],
    ['after it', 9, false, { start: 2, end: 6 }],
    ['before it, looping', 1, true, { start: 1, end: undefined }],
    ['inside it, looping', 4, true, { start: 4, end: undefined }],
  ])('the cursor %s', (_name, cursor, isLooping, expected) => {
    expect(selectionOrCursorPlay({ ...selection, cursor, isLooping })).toEqual(expected);
  });

  it('with no range highlighted it plays from the cursor', () => {
    const none = { selectionStart: 2, selectionEnd: 2, isLooping: false };
    expect(selectionOrCursorPlay({ ...none, cursor: 5 })).toEqual({ start: 5, end: undefined });
  });
});
