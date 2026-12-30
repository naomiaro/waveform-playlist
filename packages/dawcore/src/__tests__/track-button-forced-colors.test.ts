/**
 * #493: in forced colours the browser paints a pressed and an unpressed
 * toggle (Mute, Solo) in the same button colours. A pressed button opts out
 * (`forced-color-adjust: none`) and takes core's pressed colours, also under
 * the pointer. The opt-out also keeps the ring in the theme's colour: a keyboard focus on a pressed
 * button rings it in core's `focusRing` colour, outside the button. The same
 * rules as React's `TrackControls/Button` (ui-components).
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { FORCED_COLORS_QUERY, FORCED_SYSTEM_COLORS } from '@waveform-playlist/core';

/** The selectors and declarations inside the sheet's forced-colours block. */
function forcedRules(cssText: string): { selector: string; declarations: string }[] {
  const at = cssText.indexOf(`@media ${FORCED_COLORS_QUERY}`);
  expect(at).toBeGreaterThanOrEqual(0);
  const open = cssText.indexOf('{', at);
  let depth = 1;
  let i = open + 1;
  for (; i < cssText.length && depth > 0; i++) {
    if (cssText[i] === '{') depth++;
    else if (cssText[i] === '}') depth--;
  }
  const body = cssText.slice(open + 1, i - 1).replace(/\/\*[\s\S]*?\*\//g, '');
  return [...body.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([, selector, declarations]) => ({
    selector: selector.replace(/\s+/g, ' ').trim(),
    declarations: declarations
      .split(';')
      .map((d) => d.trim().replace(/\s*:\s*/, ': '))
      .filter(Boolean)
      .join('; '),
  }));
}

const PRESSED =
  `forced-color-adjust: none !important; background: ${FORCED_SYSTEM_COLORS.pressedFill} !important; ` +
  `border-color: ${FORCED_SYSTEM_COLORS.pressedFill} !important; ` +
  `color: ${FORCED_SYSTEM_COLORS.pressedText} !important`;
const FOCUSED = `outline: 2px solid ${FORCED_SYSTEM_COLORS.focusRing} !important; outline-offset: 1px !important`;

describe.each(['daw-mute-button', 'daw-solo-button'])('forced colours: %s', (tag) => {
  let cssText = '';
  beforeAll(async () => {
    await import('../index');
    const ctor = customElements.get(tag) as unknown as { elementStyles: { cssText: string }[] };
    cssText = ctor.elementStyles.map((s) => s.cssText).join('\n');
  });

  it('a pressed button takes the pressed colours, also under the pointer', () => {
    const [pressed] = forcedRules(cssText);
    expect(pressed).toEqual({
      selector: "button[aria-pressed='true']",
      declarations: PRESSED,
    });
  });

  it('a keyboard focus rings a pressed button outside its fill, any in the ring colour', () => {
    expect(forcedRules(cssText).slice(1)).toEqual([
      {
        selector: "button[aria-pressed='false']:focus-visible",
        declarations: `outline-color: ${FORCED_SYSTEM_COLORS.focusRing} !important`,
      },
      { selector: "button[aria-pressed='true']:focus-visible", declarations: FOCUSED },
    ]);
  });
});
