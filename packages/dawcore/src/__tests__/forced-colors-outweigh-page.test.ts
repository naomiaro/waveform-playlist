// In forced colours a page's `::part()` rule must not replace the system's
// colours of a control: a rule outside the shadow root wins over one inside it
// unless that one is !important, and shows after the opt-out; the colour of an
// unavailable button would be forced to that of an available one. As in React
// (ui-components' forcedColorsOutweighApp.test.tsx). The rules for the page's
// own content (`::slotted()`) and the ring of a control that does not opt out
// (the browser forces it to a system colour) are left alone.
import { describe, it, expect, beforeAll } from 'vitest';

const COLOUR =
  /^(forced-color-adjust|color|background|border|border-color|outline|outline-color|outline-offset|box-shadow):/;

/** The rules of each control in forced colours, with the names of their declarations. */
const TRACK_TOGGLE = [
  "button[aria-pressed='true']: forced-color-adjust background border-color color",
  "button[aria-pressed='true']:focus-visible: outline outline-offset",
  "button[aria-disabled='true']: color border-color",
  "button[aria-pressed='true'][aria-disabled='true']: background border-color color",
];
const TRACK_SLIDER = [
  "input[type='range']: forced-color-adjust background",
  "input[type='range']::-webkit-slider-runnable-track: background",
  "input[type='range']::-moz-range-track: background",
  "input[type='range']::-webkit-slider-thumb: background border box-shadow",
  "input[type='range']::-moz-range-thumb: background border box-shadow",
  "input[type='range']:focus-visible: outline",
  "input[type='range']:focus::-webkit-slider-thumb: border-color",
  "input[type='range']:focus::-moz-range-thumb: border-color",
];
const TRACK_ACTION = [":host button[aria-disabled='true']: color border-color"];
const FILLED_RING =
  ":is(button, input, select):focus-visible, button[aria-disabled='true']:not([aria-pressed='true']):focus-visible: outline-color";
const TRANSPORT_BUTTON = [FILLED_RING, "button:disabled, button[aria-disabled='true']: color"];
const RECORD_BUTTON = [
  FILLED_RING,
  "button:disabled, button[aria-disabled='true']: color",
  "button[aria-pressed='true']: forced-color-adjust background border-color color",
  "button[aria-pressed='true']:focus-visible: outline outline-offset",
];
const CLIP_PANEL = [FILLED_RING, "button[aria-disabled='true']: color"];
const EXPECTED: Record<string, string[]> = {
  'daw-mute-button': TRACK_TOGGLE,
  'daw-solo-button': TRACK_TOGGLE,
  'daw-volume-slider': TRACK_SLIDER,
  'daw-pan-slider': TRACK_SLIDER,
  'daw-remove-track-button': TRACK_ACTION,
  'daw-move-track-button': TRACK_ACTION,
  'daw-track-grip': TRACK_ACTION,
  'daw-play-pause-button': TRANSPORT_BUTTON,
  'daw-stop-button': TRANSPORT_BUTTON,
  'daw-record-button': RECORD_BUTTON,
  'daw-clip-controls': CLIP_PANEL,
};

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
    'daw-clip-controls',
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
    const colours = rules.map(({ selector, body }) => ({
      selector: selector.replace(/\s+/g, ' '),
      declarations: body
        .split(';')
        .map((d) => d.trim())
        .filter((d) => COLOUR.test(d)),
    }));
    const declarations = colours.flatMap((rule) => rule.declarations);
    expect(declarations.filter((d) => !d.endsWith('!important'))).toEqual([]);
    // What the control sets itself, so that a declaration taken out is noticed:
    // the page's would show in its place.
    expect(
      colours.map(
        (rule) =>
          `${rule.selector}: ${rule.declarations.map((d) => d.slice(0, d.indexOf(':'))).join(' ')}`
      )
    ).toEqual(EXPECTED[tag]);
  });
});
