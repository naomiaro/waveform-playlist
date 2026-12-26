// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import { isElementShown } from '../elementShown';

describe('isElementShown', () => {
  it('is false for an element outside the page', () => {
    const element = document.createElement('div');
    expect(isElementShown(element)).toBe(false);
    document.body.append(element);
    expect(isElementShown(element)).toBe(true);
    element.remove();
    expect(isElementShown(element)).toBe(false);
  });

  it('is false outside the page where the browser cannot say either', () => {
    const element = document.createElement('div');
    Object.assign(element, { checkVisibility: undefined });
    expect(isElementShown(element)).toBe(false);
  });

  it('asks the browser about its styles, visibility too, and is true where it cannot say', () => {
    const element = document.body.appendChild(document.createElement('div'));
    const checkVisibility = vi.fn(() => false);
    Object.assign(element, { checkVisibility });
    expect(isElementShown(element)).toBe(false);
    expect(checkVisibility).toHaveBeenCalledWith({ visibilityProperty: true });
    Object.assign(element, { checkVisibility: undefined });
    expect(isElementShown(element)).toBe(true);
  });
});
