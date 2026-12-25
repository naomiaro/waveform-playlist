// In forced colours a page's `::part()` rule must not replace the system's
// colours of a control: a rule outside the shadow root wins over one inside it
// unless that one is !important, and shows after the opt-out; the colour of an
// unavailable button would be forced to that of an available one. As in React
// (ui-components' forcedColorsOutweighApp.test.tsx). The rules for the page's
// own content (`::slotted()`) and the ring of a control that does not opt out
// (the browser forces it to a system colour) are left alone.
import { describe, it, expect, beforeAll } from 'vitest';

const COLOUR = /^(forced-color-adjust|color|background|border|border-color|outline|box-shadow):/;

describe('forced colours outweigh a page', () => {
  beforeAll(async () => {
    await import('../index');
  });

  it.each([
    'daw-mute-button',
    'daw-solo-button',
    'daw-volume-slider',
    'daw-pan-slider',
    'daw-remove-track-button',
    'daw-move-track-button',
    'daw-track-grip',
    'daw-play-pause-button',
    'daw-stop-button',
    'daw-record-button',
  ])('%s', (tag) => {
    const ctor = customElements.get(tag) as unknown as { elementStyles: { cssText: string }[] };
    const css = ctor.elementStyles
      .map((s) => s.cssText)
      .join('\n')
      .replace(/\/\*[\s\S]*?\*\//g, '');
    const media = /@media \(forced-colors: active\)\s*\{((?:[^{}]*\{[^{}]*\})*)\s*\}/g;
    const rules = [...css.matchAll(media)]
      .flatMap(([, body]) => [...body.matchAll(/([^{}]+)\{([^{}]*)\}/g)])
      .map(([, selector, body]) => ({ selector: selector.trim(), body }))
      .filter(({ selector }) => !selector.includes('::slotted'))
      .filter(({ selector }) => selector !== 'button:focus-visible');
    const colours = rules.flatMap(({ body }) =>
      body
        .split(';')
        .map((d) => d.trim())
        .filter((d) => COLOUR.test(d))
    );
    expect(colours.length).toBeGreaterThan(0);
    expect(colours.filter((d) => !d.endsWith('!important'))).toEqual([]);
  });
});
