/**
 * #481: what only draws is out of the accessibility tree (a `<canvas>` with no
 * name is announced as "canvas" or "image"). The drawing inside the element is
 * hidden, not the host: the page's attributes on it stay its own.
 */
import { describe, it, expect, beforeAll, afterEach } from 'vitest';

type Drawn = HTMLElement & { length: number; updateComplete: Promise<boolean> };

beforeAll(async () => {
  await import('../elements/daw-waveform');
  await import('../elements/daw-piano-roll');
  await import('../elements/daw-spectrogram');
});
afterEach(() => {
  document.body.innerHTML = '';
});

describe.each(['daw-waveform', 'daw-piano-roll', 'daw-spectrogram'])('%s (#481)', (tag) => {
  it('hides each canvas from assistive technology, and not the host', async () => {
    const el = document.createElement(tag) as Drawn;
    el.length = 1500;
    document.body.appendChild(el);
    await el.updateComplete;
    const canvases = [...el.shadowRoot!.querySelectorAll('canvas')];
    expect(canvases).toHaveLength(2);
    for (const canvas of canvases) {
      expect(canvas.closest('[aria-hidden="true"]')).not.toBeNull();
    }
    expect(el.hasAttribute('aria-hidden')).toBe(false);
  });
});
