import { describe, it, expect } from 'vitest';
import { FOCUS_RING_WIDTH, edgedFocusRingCss } from '../focusRing';
import { playheadEdgeColor } from '../playheadLook';

describe('edgedFocusRingCss', () => {
  const css = edgedFocusRingCss('var(--text, #eee)').replace(/\s+/g, ' ');
  const edge = playheadEdgeColor('var(--text, #eee)');

  it('is the 3 px ring with a 1 px black or white edge on each side, inside its box', () => {
    expect(FOCUS_RING_WIDTH).toBe(3);
    // From the outside: the border, the ring over the shadow, and the shadow's last pixel.
    expect(css).toContain(`border: 1px solid ${edge};`);
    expect(css).toContain('outline: 3px solid var(--text, #eee); outline-offset: -4px;');
    expect(css).toContain(`box-shadow: inset 0 0 0 4px ${edge};`);
    expect(css).toContain('box-sizing: border-box;');
  });

  it('takes no press from what it covers', () => {
    expect(css).toContain('pointer-events: none;');
  });

  it('is one system colour in forced colours, with no edge', () => {
    expect(css).toContain(
      '@media (forced-colors: active) { border-width: 0; outline-color: Highlight; }'
    );
  });
});
