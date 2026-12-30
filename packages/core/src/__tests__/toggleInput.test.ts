import { describe, expect, it } from 'vitest';
import { isToggleInput } from '../toggleInput';

describe('isToggleInput', () => {
  it.each(['checkbox', 'radio'])('is true for an input of type %s', (type) => {
    expect(isToggleInput({ localName: 'input', type })).toBe(true);
  });

  it.each([
    { localName: 'input', type: 'range' },
    { localName: 'app-toggle', type: 'checkbox' },
    { localName: 'button', type: 'button' },
    {},
    null,
    undefined,
  ])('is false for %o', (target) => {
    expect(isToggleInput(target)).toBe(false);
  });
});
