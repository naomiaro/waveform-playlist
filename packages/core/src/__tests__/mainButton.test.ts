import { describe, it, expect } from 'vitest';
import { isMainButtonPress } from '../index';

describe('isMainButtonPress', () => {
  it.each([
    [0, 1, true],
    // An event a script made, with no `buttons`.
    [0, 0, true],
    [0, 3, false],
    [0, 5, false],
    [1, 4, false],
    [2, 2, false],
    [2, 3, false],
  ])('button %s with buttons %s: %s', (button, buttons, expected) => {
    expect(isMainButtonPress({ button, buttons })).toBe(expected);
  });
});
