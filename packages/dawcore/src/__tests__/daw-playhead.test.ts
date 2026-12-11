import { describe, it, expect, beforeAll } from 'vitest';
import { DEFAULT_PLAYHEAD_WIDTH } from '@waveform-playlist/core';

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

  it('setPosition translates the line to the given pixel offset', async () => {
    const el = document.createElement('daw-playhead') as any;
    document.body.appendChild(el);
    await el.updateComplete;
    el.setPosition(42.5);
    const line = el.shadowRoot.querySelector('div');
    expect(line.style.transform).toContain('42.5');
    document.body.removeChild(el);
  });
});
