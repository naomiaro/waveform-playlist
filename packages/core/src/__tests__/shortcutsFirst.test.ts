// @vitest-environment happy-dom
import { describe, it, expect, vi } from 'vitest';
import { registerShortcutsFirst, takenBeforeAnnotationKeys } from '../shortcutsFirst';

const press = (key: string) => new KeyboardEvent('keydown', { key });

describe('shortcutsFirst', () => {
  it('is false with no check registered', () => {
    expect(takenBeforeAnnotationKeys({}, press('Enter'))).toBe(false);
  });

  it('asks every registered check of the editor until one takes the key', () => {
    const editor = {};
    const never = vi.fn(() => false);
    const enter = vi.fn((e: KeyboardEvent) => e.key === 'Enter');
    registerShortcutsFirst(editor, never);
    registerShortcutsFirst(editor, enter);
    expect(takenBeforeAnnotationKeys(editor, press('Enter'))).toBe(true);
    expect(takenBeforeAnnotationKeys(editor, press('Home'))).toBe(false);
    expect(never).toHaveBeenCalledTimes(2);
  });

  it("does not ask another editor's checks (#1170)", () => {
    const a = {};
    const b = {};
    const ofA = vi.fn(() => true);
    registerShortcutsFirst(a, ofA);
    expect(takenBeforeAnnotationKeys(b, press('Escape'))).toBe(false);
    expect(ofA).not.toHaveBeenCalled();
    expect(takenBeforeAnnotationKeys(a, press('Escape'))).toBe(true);
  });

  it('with no editor nothing is registered and nothing goes first', () => {
    const check = vi.fn(() => true);
    for (const none of [null, undefined as unknown as null]) {
      const off = registerShortcutsFirst(none, check);
      expect(takenBeforeAnnotationKeys(none, press('Escape'))).toBe(false);
      expect(off).not.toThrow();
    }
    expect(check).not.toHaveBeenCalled();
  });

  it('forgets a check once it is removed, and keeps the others', () => {
    const editor = {};
    const off = registerShortcutsFirst(editor, (e) => e.key === 'Enter');
    registerShortcutsFirst(editor, (e) => e.key === 'Home');
    off();
    expect(takenBeforeAnnotationKeys(editor, press('Enter'))).toBe(false);
    expect(takenBeforeAnnotationKeys(editor, press('Home'))).toBe(true);
  });

  it('is shared by a second copy of the module', async () => {
    const editor = {};
    registerShortcutsFirst(editor, () => true);
    vi.resetModules();
    const copy = await import('../shortcutsFirst');
    expect(copy.registerShortcutsFirst).not.toBe(registerShortcutsFirst);
    expect(copy.takenBeforeAnnotationKeys(editor, press('x'))).toBe(true);
    expect(copy.takenBeforeAnnotationKeys({}, press('x'))).toBe(false);
  });
});
