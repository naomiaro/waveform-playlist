// #1108: an unavailable control (`aria-disabled`) keeps focus, so it dims its
// content, never itself: an opacity on the button would fade its focus
// ring with it. And a slider that opts out of forced colours rings a
// keyboard focus in core's focus-ring colour, as React's sliders do.
import { describe, it, expect, beforeAll } from 'vitest';
import {
  FOCUS_RING_WIDTH,
  FORCED_SYSTEM_COLORS,
  TOGGLE_FOCUS_RING_OFFSET,
  UNAVAILABLE_TRACK_BUTTON_SHARE,
  UNAVAILABLE_TRANSPORT_BUTTON_SHARE,
} from '@waveform-playlist/core';
import { definedTags } from './helpers/defined-tags';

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
  // The browser's own ring is under 3:1 in WebKit, in our runs. Every element of the package
  // whose shadow tree has a native control draws its own.
  it('no native control is left with the ring of the browser', async () => {
    await import('../index');
    const checked: string[] = [];
    for (const tag of definedTags().tags) {
      const el = document.createElement(tag) as HTMLElement & { updateComplete?: Promise<unknown> };
      document.body.appendChild(el);
      await el.updateComplete;
      const native = [
        ...(el.shadowRoot?.querySelectorAll('button, input, select, textarea') ?? []),
      ];
      const colour = String.raw`(?:var\(--daw-controls-text, #e0d4c8\)|currentColor)`;
      const rings = [
        ...styleText(tag).matchAll(
          new RegExp(
            String.raw`([^{}]*):focus-visible\s*\{\s*outline:\s*${FOCUS_RING_WIDTH}px solid ${colour};`,
            'g'
          )
        ),
      ].map(([, selector]) => selector.trim());
      for (const control of native) {
        // A toggle's rule is for one with its state, which a linked one has.
        if (control.matches('button') && rings.includes('button[aria-pressed]')) continue;
        expect(
          rings.some((selector) => control.matches(selector)),
          `${tag}: ${control.outerHTML}`
        ).toBe(true);
      }
      el.remove();
      if (native.length > 0) checked.push(tag);
    }
    expect(checked).toEqual(expect.arrayContaining([...TAGS, 'daw-time-format']));
  });

  it('the text of an annotation list row that is being edited has the same ring', async () => {
    await import('../index');
    const css = styleText('daw-annotation-list').replace(/\s+/g, ' ');
    const field = ".annotation-row-text[contenteditable='true']:focus-visible";
    const ring = `${field} { outline: ${FOCUS_RING_WIDTH}px solid var(--daw-annotation-text-color, #e0d4c8);`;
    const forced = `${field} { outline-color: ${FORCED_SYSTEM_COLORS.focusRing};`;
    expect(css).toContain(ring);
    // After it, or it would lose: a media query adds no weight.
    expect(css.indexOf(forced)).toBeGreaterThan(css.indexOf(ring));
  });

  // Its word is dimmed through the alpha, also under the pointer: the ring
  // takes the colour without it.
  it.each(['daw-play-pause-button', 'daw-stop-button', 'daw-time-format', 'daw-clip-controls'])(
    '%s: the ring is in the colour of the word, undimmed',
    async (tag) => {
      await import('../index');
      expect(styleText(tag).replace(/\s+/g, ' ')).toContain(
        ':is(button, input, select):focus-visible { outline: 3px solid currentColor; outline-color: rgb(from currentColor r g b / 1); outline-offset: -4px; }'
      );
    }
  );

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
        /button\[aria-pressed='true'\]\[aria-disabled='true'\] \{ background: GrayText !important; border-color: GrayText !important; color: Canvas !important; \}/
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

  // A toggle's ring is drawn outside its fill (core's offset), pressed or
  // not, as in the React editor; an unavailable one keeps core's share in
  // each colour, the pressed one included (its word, fill and border).
  it.each(['daw-mute-button', 'daw-solo-button'])(
    "%s: a toggle's ring is outside its fill; an unavailable one keeps core's share",
    (tag) => {
      const text = styleText(tag)
        .replace(/\s+/g, ' ')
        .replace(/\(\s+/g, '(')
        .replace(/\s+\)/g, ')');
      const outside = text.split('@media (forced-colors: active)')[0];
      expect(outside).toMatch(
        new RegExp(
          `button\\[aria-pressed\\]:focus-visible \\{ outline: ${FOCUS_RING_WIDTH}px solid var\\(--daw-controls-text, #e0d4c8\\); outline-offset: ${TOGGLE_FOCUS_RING_OFFSET}px; \\}`
        )
      );
      const share = `${UNAVAILABLE_TRACK_BUTTON_SHARE}%`;
      // The rule out of forced colours: the one that mixes colours.
      const rule = (selector: string) =>
        Array.from(text.matchAll(/([^{}]+)\{([^{}]*)\}/g)).find(
          ([, sel, body]) => sel.trim() === selector && body.includes('color-mix')
        )?.[2] ?? '';
      const unavailable = rule("button[aria-disabled='true']");
      expect(unavailable).toContain(`var(--daw-controls-text, #e0d4c8) ${share}, transparent)`);
      expect(unavailable).toMatch(
        new RegExp(
          `background: color-mix\\(in srgb, var\\(--daw-controls-button-background[^;]*\\) ${share}, transparent\\)`
        )
      );
      expect(unavailable).toMatch(
        new RegExp(
          `border-color: color-mix\\(in srgb, var\\(--daw-controls-button-border[^;]*\\) ${share}, transparent\\)`
        )
      );
      const pressed = rule("button[aria-pressed='true'][aria-disabled='true']");
      expect(pressed).toMatch(
        new RegExp(
          `color: color-mix\\(in srgb, var\\(--daw-controls-pressed-text[^)]*\\) ${share}, transparent\\)`
        )
      );
      expect(pressed).toContain(
        `background: color-mix(in srgb, var(--_pressed-color) ${share}, transparent)`
      );
      expect(pressed).toContain(
        `border-color: color-mix(in srgb, var(--_pressed-color) ${share}, transparent)`
      );
    }
  );

  // The transport buttons keep core's transport share, as React's
  // BaseControlButton; the track sliders core's track share, as React's.
  it.each(['daw-stop-button', 'daw-play-pause-button'])(
    "%s: an unavailable one keeps core's transport share",
    (tag) => {
      const text = styleText(tag).replace(/\s+/g, ' ').replace(/\s+\)/g, ')');
      expect(text).toContain(`${UNAVAILABLE_TRANSPORT_BUTTON_SHARE}%, transparent)`);
      expect(text).toMatch(new RegExp(`opacity: ${UNAVAILABLE_TRANSPORT_BUTTON_SHARE / 100};`));
    }
  );

  it.each(['daw-volume-slider', 'daw-pan-slider'])(
    "%s: an unavailable one keeps core's track share",
    (tag) => {
      const text = styleText(tag).replace(/\s+/g, ' ');
      const dims = Array.from(
        text.matchAll(/aria-disabled='true'\]::[^{]*\{ opacity: ([0-9.]+); \}/g)
      );
      expect(dims.length).toBe(2);
      for (const [, value] of dims)
        expect(Number(value)).toBe(UNAVAILABLE_TRACK_BUTTON_SHARE / 100);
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
