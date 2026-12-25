/**
 * #481: `<daw-editor>` is a group named `Audio editor`, by default semantics
 * (`ElementInternals`), so the page's own `role` and `aria-label` win and the
 * editor writes no attribute on its host. happy-dom has no `attachInternals`:
 * it is stubbed with an object that keeps what the element sets.
 */
import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';

type Internals = { states: Set<string>; role?: string; ariaLabel?: string };
const internals = new WeakMap<Element, Internals>();
const proto = HTMLElement.prototype as unknown as { attachInternals?: () => unknown };
const original = proto.attachInternals;

beforeAll(async () => {
  proto.attachInternals = function (this: HTMLElement) {
    const own: Internals = { states: new Set() };
    internals.set(this, own);
    return own;
  };
  await import('../elements/daw-editor');
});
afterAll(() => {
  proto.attachInternals = original;
});
afterEach(() => {
  document.body.innerHTML = '';
});

describe('<daw-editor> role and name (#481)', () => {
  it('is a group named Audio editor by default semantics, with no attribute on the host', async () => {
    const editor = document.createElement('daw-editor');
    document.body.appendChild(editor);
    await (editor as unknown as { updateComplete: Promise<boolean> }).updateComplete;
    expect(internals.get(editor)).toMatchObject({ role: 'group', ariaLabel: 'Audio editor' });
    expect(editor.hasAttribute('role')).toBe(false);
    expect(editor.hasAttribute('aria-label')).toBe(false);
  });

  it('works where the browser has no attachInternals', () => {
    const stub = proto.attachInternals;
    proto.attachInternals = undefined;
    try {
      expect(() => document.createElement('daw-editor')).not.toThrow();
    } finally {
      proto.attachInternals = stub;
    }
  });
});
