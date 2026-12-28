/**
 * A property the page set before <daw-annotation> was defined wins over the
 * attribute: the browser's upgrade calls attributeChangedCallback for each
 * attribute right after the constructor, in the same task, and the element
 * skips those calls for the keys it replayed until a microtask (#983, fix
 * round 2; Lit's replay order, as <daw-audio-clip>). happy-dom 21 runs no
 * attributeChangedCallback at an upgrade (notes/testing.md), so the test
 * makes the browser's call by hand; Chromium was checked with a script.
 *
 * A file of its own: <daw-annotation> must stay undefined until the test
 * defines it, and a definition cannot be undone (skill unit-testing).
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import type { DawAnnotationElement } from '../elements/daw-annotation';

type Upgrading = HTMLElement &
  Record<string, unknown> & {
    attributeChangedCallback(name: string, old: string | null, value: string | null): void;
  };

afterEach(() => {
  vi.restoreAllMocks();
  document.body.innerHTML = '';
});

describe('<daw-annotation> property set before its definition, and the attribute', () => {
  it("the property wins over the upgrade's attribute call; a later attribute change is read", async () => {
    expect(customElements.get('daw-annotation')).toBeUndefined();
    const el = document.createElement('daw-annotation') as unknown as Upgrading;
    el.setAttribute('start', '1');
    el.setAttribute('end', '2');
    el.start = 1.5;
    // Out of the document the definition does not upgrade it; happy-dom
    // upgrades it when it connects, in this task, and the browser's
    // attribute calls follow the constructor.
    await import('../elements/daw-annotation');
    document.body.appendChild(el);
    const upgraded = el as unknown as Upgrading & DawAnnotationElement;
    expect(Object.prototype.hasOwnProperty.call(upgraded, 'start')).toBe(false);
    upgraded.attributeChangedCallback('start', null, '1');
    upgraded.attributeChangedCallback('end', null, '2');
    expect(upgraded.start).toBe(1.5); // the property wins
    expect(upgraded.end).toBe(2); // no property for it: the attribute
    expect(upgraded.getAttribute('start')).toBe('1');
    await Promise.resolve();
    upgraded.setAttribute('start', '3'); // after the microtask: read normally
    expect(upgraded.start).toBe(3);
    // An attribute added later (old === null) is read too.
    upgraded.removeAttribute('start');
    upgraded.setAttribute('start', '4');
    expect(upgraded.start).toBe(4);
  });
});
