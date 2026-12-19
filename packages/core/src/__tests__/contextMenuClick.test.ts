import { describe, it, expect, vi, afterEach } from 'vitest';
import { isContextMenuClick } from '../contextMenuClick';

describe('isContextMenuClick', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it.each([
    ['MacIntel', true, true],
    ['MacIntel', false, false],
    ['Win32', true, false],
    ['Linux x86_64', true, false],
    ['iPhone', true, false],
  ])('on %s with ctrlKey %s: %s', (platform, ctrlKey, expected) => {
    vi.stubGlobal('navigator', { platform });
    expect(isContextMenuClick({ ctrlKey })).toBe(expected);
  });

  it('is false where there is no navigator', () => {
    vi.stubGlobal('navigator', undefined);
    expect(isContextMenuClick({ ctrlKey: true })).toBe(false);
  });
});
