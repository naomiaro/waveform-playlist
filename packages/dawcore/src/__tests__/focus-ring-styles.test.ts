// #1108: an unavailable control (`aria-disabled`) keeps focus, so it dims its
// content, never itself: an opacity on the button would fade the browser's
// focus ring with it. And a slider that opts out of forced colours rings a
// keyboard focus in core's focus-ring colour, as React's sliders do.
import { describe, it, expect, beforeAll } from 'vitest';
import {
  FORCED_SYSTEM_COLORS,
  PRESSED_FOCUS_RING_OFFSET,
  UNAVAILABLE_TRACK_BUTTON_SHARE,
} from '@waveform-playlist/core';

const TAGS = [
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
];

beforeAll(async () => {
  await Promise.all(TAGS.map((tag) => import(`../elements/${tag}.ts`)));
});

/** The text of an element class's styles, comments removed. */
function styleText(tag: string): string {
  const ctor = customElements.get(tag) as unknown as {
    elementStyles: { cssText?: string }[];
  };
  expect(ctor, tag).toBeDefined();
  return ctor.elementStyles
    .map((style) => style.cssText ?? '')
    .join('\n')
    .replace(/\/\*[\s\S]*?\*\//g, '');
}

describe('focus rings of the dawcore controls', () => {
  it.each(TAGS)('%s: an unavailable control is dimmed without an opacity on it', (tag) => {
    const rules = Array.from(styleText(tag).matchAll(/([^{}]*aria-disabled[^{}]*)\{([^{}]*)\}/g));
    expect(rules.length, tag).toBeGreaterThan(0);
    for (const [, selector, body] of rules) {
      // A rule for a part inside the control (a slider's track or thumb) may
      // fade it, and one that excludes the state (`:not([aria-disabled…])`)
      // is not about it.
      if (/::/.test(selector)) continue;
      if (!/aria-disabled/.test(selector.replace(/:not\([^)]*\)/g, ''))) continue;
      expect(`${selector.trim()} { ${body.trim()} }`).not.toMatch(/opacity/);
    }
  });

  // The page's content slotted into an unavailable button is dimmed at the
  // share the button's own text is (maintainer, 2026-12-14): by an opacity on
  // `::slotted(*)` alone, so the button's ring and border keep full strength.
  // Its colour is the button's full one, so a child that takes `currentColor`
  // is not dimmed twice.
  it.each([
    ['daw-play-pause-button', '0.4'],
    ['daw-stop-button', '0.4'],
    ['daw-record-button', '0.4'],
    ['daw-remove-track-button', '0.3'],
    ['daw-move-track-button', '0.3'],
    ['daw-track-grip', '0.3'],
  ])('%s: slotted content of an unavailable button is dimmed to %s', (tag, opacity) => {
    const rules = Array.from(
      styleText(tag).matchAll(
        /([^{}]*aria-disabled='true'\][^{}]*::slotted\(\*\)[^{}]*)\{([^{}]*)\}/g
      )
    );
    const bodies = rules.map(([, , body]) => body.replace(/\s+/g, ' '));
    expect(
      bodies.some((body) => body.includes(`opacity: ${opacity}`)),
      tag
    ).toBe(true);
    expect(
      bodies.some((body) => /color: var\(--daw-controls-text/.test(body)),
      tag
    ).toBe(true);
  });

  // A pressed Mute or Solo opts out of forced colours (#493); unavailable,
  // it is a GrayText fill under the Canvas colour, as in the React editor.
  it.each(['daw-mute-button', 'daw-solo-button'])(
    '%s: pressed and unavailable in forced colours is a GrayText fill',
    (tag) => {
      const forced = styleText(tag)
        .split('@media (forced-colors: active)')
        .slice(1)
        .join('\n')
        .replace(/\s+/g, ' ');
      expect(forced).toMatch(
        /button\[aria-pressed='true'\]\[aria-disabled='true'\] \{ background: GrayText; border-color: GrayText; color: Canvas; \}/
      );
    }
  );

  // In forced colours GrayText is the dimming: slotted content's opacity is
  // lifted, or it would be dimmed twice. Both unavailable selectors of a
  // transport button (`:disabled` and `aria-disabled`) carry it.
  it.each([
    [
      'daw-stop-button',
      ['button:disabled ::slotted(*)', "button[aria-disabled='true'] ::slotted(*)"],
    ],
    ['daw-remove-track-button', [":host button[aria-disabled='true'] ::slotted(*)"]],
    ['daw-track-grip', [":host button[aria-disabled='true'] ::slotted(*)"]],
  ])('%s: in forced colours slotted content is not dimmed twice', (tag, selectors) => {
    const forced = styleText(tag).split('@media (forced-colors: active)').slice(1).join('\n');
    const rules = Array.from(forced.matchAll(/([^{}]+)\{([^{}]*)\}/g)).map(
      ([, selector, body]) => ({
        selectors: selector.split(',').map((x) => x.trim()),
        body: body.replace(/\s+/g, ' '),
      })
    );
    for (const selector of selectors) {
      expect(
        rules.some((rule) => rule.selectors.includes(selector) && /opacity: 1\b/.test(rule.body)),
        `${tag} ${selector}`
      ).toBe(true);
    }
  });

  // A hover changes the colour, not the opacity, which would fade the ring of
  // a focused button under the pointer.
  it.each(['daw-stop-button', 'daw-play-pause-button', 'daw-record-button'])(
    '%s: the hover does not fade the button',
    (tag) => {
      const hover = Array.from(styleText(tag).matchAll(/([^{}]*:hover[^{}]*)\{([^{}]*)\}/g));
      expect(hover.length).toBeGreaterThan(0);
      for (const [, selector, body] of hover) {
        expect(`${selector.trim()} { ${body} }`).not.toMatch(/opacity/);
      }
    }
  );

  // A pressed toggle's ring is drawn outside its fill (core's offset), as in
  // the React editor; the share of an unavailable one is core's.
  it.each(['daw-mute-button', 'daw-solo-button'])(
    "%s: a pressed toggle's ring is outside its fill; an unavailable one keeps core's share",
    (tag) => {
      const text = styleText(tag).replace(/\s+/g, ' ');
      const outside = text.split('@media (forced-colors: active)')[0];
      expect(outside).toMatch(
        new RegExp(
          `button\\[aria-pressed='true'\\]:focus-visible \\{ outline-offset: ${PRESSED_FOCUS_RING_OFFSET}px; \\}`
        )
      );
      expect(text).toContain(`${UNAVAILABLE_TRACK_BUTTON_SHARE}%, transparent`);
    }
  );

  // The remove button and the grip, muted at rest, take the full text colour
  // on keyboard focus as on hover.
  it.each(['daw-remove-track-button', 'daw-track-grip'])(
    '%s: a keyboard focus shows the full text colour',
    (tag) => {
      const rules = Array.from(styleText(tag).matchAll(/([^{}]+)\{([^{}]*)\}/g)).map(
        ([, selector, body]) => ({
          selectors: selector.split(',').map((x) => x.trim()),
          body: body.replace(/\s+/g, ' '),
        })
      );
      expect(
        rules.some(
          (rule) =>
            rule.selectors.includes("button:focus-visible:not([aria-disabled='true'])") &&
            /^\s*color: var\(--daw-controls-text,/.test(rule.body)
        )
      ).toBe(true);
    }
  );

  it.each(['daw-volume-slider', 'daw-pan-slider'])(
    '%s: in forced colours a keyboard focus is ringed in the focus-ring colour',
    (tag) => {
      const forced = styleText(tag).split('@media (forced-colors: active)')[1] ?? '';
      expect(forced).toMatch(
        new RegExp(
          `input\\[type='range'\\]:focus-visible\\s*\\{\\s*outline:\\s*2px solid ${FORCED_SYSTEM_COLORS.focusRing}`
        )
      );
    }
  );
});
