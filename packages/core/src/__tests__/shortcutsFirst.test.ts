// @vitest-environment happy-dom
import { describe, it, expect, vi } from 'vitest';
import { registerShortcutsFirst, takenBeforeAnnotationKeys } from '../shortcutsFirst';

const press = (key: string) => new KeyboardEvent('keydown', { key });

describe('shortcutsFirst', () => {
  it('is false with no check registered', () => {
    expect(takenBeforeAnnotationKeys(press('Enter'))).toBe(false);
  });

  it('asks every registered check until one takes the key', () => {
    const never = vi.fn(() => false);
    const enter = vi.fn((e: KeyboardEvent) => e.key === 'Enter');
    const offNever = registerShortcutsFirst(never);
    const offEnter = registerShortcutsFirst(enter);
    try {
      expect(takenBeforeAnnotationKeys(press('Enter'))).toBe(true);
      expect(takenBeforeAnnotationKeys(press('Home'))).toBe(false);
      expect(never).toHaveBeenCalled();
    } finally {
      offNever();
      offEnter();
    }
  });

  it('forgets a check once it is removed', () => {
    const off = registerShortcutsFirst(() => true);
    off();
    expect(takenBeforeAnnotationKeys(press('Enter'))).toBe(false);
  });

  it('is shared by a second copy of the module', async () => {
    const off = registerShortcutsFirst(() => true);
    try {
      vi.resetModules();
      const copy = await import('../shortcutsFirst');
      expect(copy.takenBeforeAnnotationKeys(press('x'))).toBe(true);
    } finally {
      off();
    }
  });
});
