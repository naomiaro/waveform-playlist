import { describe, it, expect, beforeAll, afterEach, vi } from 'vitest';
import type { CSSResult } from 'lit';
import {
  DEFAULT_PLAYHEAD_WIDTH,
  playheadEdgeColor,
  playheadEdgeCss,
} from '@waveform-playlist/core';
import type { DawPlayheadElement } from '../elements/daw-playhead';
import { themeVar } from '../styles/theme';

beforeAll(async () => {
  await import('../elements/daw-playhead');
});

describe('DawPlayheadElement', () => {
  it('is registered as a custom element', () => {
    expect(customElements.get('daw-playhead')).toBeDefined();
  });

  it('uses Shadow DOM', () => {
    const el = document.createElement('daw-playhead') as any;
    document.body.appendChild(el);
    expect(el.shadowRoot).toBeTruthy();
    document.body.removeChild(el);
  });

  it('draws the line as wide as the default both editors share (#1164)', () => {
    const styles = customElements.get('daw-playhead') as unknown as {
      styles: { cssText: string };
    };
    expect(DEFAULT_PLAYHEAD_WIDTH).toBe(1);
    expect(styles.styles.cssText).toMatch(new RegExp(`width: ${DEFAULT_PLAYHEAD_WIDTH}px;`));
  });

  // #1342: a black or white edge on each side, so the line is seen on a
  // waveform of its own brightness.
  it('has an edge on each side: --daw-playhead-edge-color, else black or white by its colour', () => {
    const { cssText } = (customElements.get('daw-playhead') as unknown as { styles: CSSResult })
      .styles;
    const line = themeVar('--daw-playhead-color').cssText;
    expect(cssText).toContain(
      playheadEdgeCss(line, `var(--daw-playhead-edge-color, ${playheadEdgeColor(line)})`)
    );
  });

  describe('position', () => {
    async function mount() {
      const el = document.createElement('daw-playhead') as DawPlayheadElement;
      document.body.appendChild(el);
      await el.updateComplete;
      const line = el.shadowRoot!.querySelector('div')!;
      return { el, at: () => line.style.transform };
    }

    afterEach(() => {
      document.body.replaceChildren();
      vi.unstubAllGlobals();
    });

    it.each([
      [1, 42],
      [2, 42.5],
      [1.25, 42.4],
    ])(
      'setPosition(42.4) at a device pixel ratio of %d draws the line at %d px',
      async (ratio, px) => {
        vi.stubGlobal('devicePixelRatio', ratio);
        const { el, at } = await mount();
        el.setPosition(42.4);
        expect(at()).toBe(`translate3d(${px}px, 0, 0)`);
      }
    );

    it('a change of the ratio places a resting line again, from the position it was given', async () => {
      const changes: (() => void)[] = [];
      vi.stubGlobal('devicePixelRatio', 1);
      vi.stubGlobal('matchMedia', () => ({
        addEventListener: (_: string, cb: () => void) => changes.push(cb),
        removeEventListener: () => {},
      }));
      const { el, at } = await mount();
      el.setPosition(42.4);
      vi.stubGlobal('devicePixelRatio', 2);
      changes[0]();
      await el.updateComplete;
      expect(at()).toBe('translate3d(42.5px, 0, 0)');
    });
  });
});
