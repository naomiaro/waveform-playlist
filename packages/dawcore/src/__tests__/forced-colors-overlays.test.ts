// #1140: in forced colours the browser forces an element's background to the
// page colour, so the playhead line and the time selection disappeared. They
// opt out (`forced-color-adjust: none`) and take core's system colours: the
// playhead a solid line, the selection a see-through fill with solid edges.
// happy-dom evaluates no media query: the rule is read from the styles.
import { describe, it, expect, beforeAll } from 'vitest';
import { FORCED_SYSTEM_COLORS } from '@waveform-playlist/core';
import type { CSSResult } from 'lit';

beforeAll(async () => {
  await import('../elements/daw-playhead');
  await import('../elements/daw-selection');
});

/** The declarations for `div` inside the element's forced-colours media rule. */
function forcedDivRule(tag: string): string | undefined {
  const styles = (customElements.get(tag) as unknown as { styles: CSSResult }).styles;
  const css = styles.cssText
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\s+/g, ' ')
    .replace(/\( /g, '(')
    .replace(/ \)/g, ')');
  return css.match(/@media \(forced-colors: active\) \{ div \{ ([^}]*) \} \}/)?.[1].trim();
}

describe('forced colours: playhead and selection', () => {
  it('the playhead line opts out and takes the playhead colour', () => {
    expect(forcedDivRule('daw-playhead')).toBe(
      `forced-color-adjust: none; background: ${FORCED_SYSTEM_COLORS.playhead}; outline: none;`
    );
  });

  it('the selection is a see-through fill of the selection colour with solid edges', () => {
    const colour = FORCED_SYSTEM_COLORS.selection;
    expect(forcedDivRule('daw-selection')).toBe(
      'forced-color-adjust: none; box-sizing: border-box; ' +
        `background: color-mix(in srgb, ${colour} 30%, transparent); ` +
        `border-inline: 2px solid ${colour};`
    );
  });
});
