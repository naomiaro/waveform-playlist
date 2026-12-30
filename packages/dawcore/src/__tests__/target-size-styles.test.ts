// #1111: the track controls' pointer targets are core's minimum (WCAG 2.5.8),
// as React's. happy-dom lays nothing out, so this reads the styles; the drawn
// sizes are measured in a browser: e2e/target-size.spec.ts.
import { describe, it, expect, beforeAll } from 'vitest';
import {
  FORCED_COLORS_QUERY,
  INSET_FOCUS_RING_OFFSET,
  MIN_TARGET_SIZE,
} from '@waveform-playlist/core';

const BUTTONS = [
  'daw-mute-button',
  'daw-solo-button',
  'daw-remove-track-button',
  'daw-move-track-button',
  'daw-track-grip',
];
const SLIDERS = ['daw-volume-slider', 'daw-pan-slider'];
const SIZE = `${MIN_TARGET_SIZE}px`;

beforeAll(async () => {
  await Promise.all(
    [...BUTTONS, ...SLIDERS, 'daw-track-controls'].map((tag) => import(`../elements/${tag}.ts`))
  );
});

/** The stylesheet of `tag`, without comments, on one line. */
function cssOf(tag: string): string {
  const ctor = customElements.get(tag) as unknown as { elementStyles: { cssText?: string }[] };
  return ctor.elementStyles
    .map((style) => style.cssText ?? '')
    .join('\n')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\s+/g, ' ');
}

/** The declarations of every rule of `tag` with this selector, in `@media` or not. */
function declarations(tag: string, selector: string): string {
  return Array.from(cssOf(tag).matchAll(/([^{}]+)\{([^{}]*)\}/g))
    .filter(([, name]) => name.trim() === selector)
    .map(([, , body]) => body)
    .join(' ');
}

describe('pointer target sizes of the track controls', () => {
  it.each(BUTTONS)('%s is at least the minimum each way', (tag) => {
    const button = declarations(tag, 'button');
    expect(button).toContain('box-sizing: border-box;');
    expect(button).toContain(`min-width: ${SIZE};`);
    expect(button).toContain(`min-height: ${SIZE};`);
  });

  it.each(SLIDERS)('%s: the input and its row are as high as the minimum', (tag) => {
    expect(declarations(tag, "input[type='range']")).toContain(` height: ${SIZE};`);
    expect(declarations(tag, ':host')).toContain(`min-height: ${SIZE};`);
  });

  it('every row of the strip is one target high, with nothing between them', () => {
    expect(declarations('daw-track-controls', ':host')).toContain('padding: 0 8px 0 12px;');
    for (const row of ['.header', 'daw-volume-slider, daw-pan-slider']) {
      expect(declarations('daw-track-controls', row), row).toContain(` height: ${SIZE};`);
    }
  });

  it.each([...SLIDERS, 'daw-remove-track-button', 'daw-move-track-button', 'daw-track-grip'])(
    "%s draws its focus ring inside, where the strip's edge does not clip it",
    (tag) => {
      const selector = SLIDERS.includes(tag)
        ? "input[type='range']:focus-visible"
        : 'button:focus-visible';
      expect(declarations(tag, selector)).toContain(
        `outline-offset: ${INSET_FOCUS_RING_OFFSET}px;`
      );
    }
  );

  it.each(['daw-remove-track-button', 'daw-move-track-button', 'daw-track-grip'])(
    "%s: the ring is not the colour of the selected track's mark in forced colours",
    (tag) => {
      expect(cssOf(tag)).toContain(
        `@media ${FORCED_COLORS_QUERY} { button:focus-visible { outline-color: CanvasText !important; }`
      );
    }
  );
});
