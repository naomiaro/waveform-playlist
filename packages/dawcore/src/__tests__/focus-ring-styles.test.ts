// #1108: an unavailable control (`aria-disabled`) keeps focus, so it dims its
// content, never itself: an opacity on the button would fade the browser's
// focus ring with it. And a slider that opts out of forced colours rings a
// keyboard focus in core's focus-ring colour, as React's sliders do.
import { describe, it, expect, beforeAll } from 'vitest';
import { FORCED_SYSTEM_COLORS } from '@waveform-playlist/core';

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
