// @vitest-environment jsdom
//
// A BaseControlButton with `aria-pressed` is drawn as Mute and Solo are:
// filled while on, outlined while off, so the state is not told by a shade
// alone. Off is the theme's pair of colours swapped, so its word keeps the
// contrast of the pair (themeContrast.test.tsx).
import React from 'react';
import { render, cleanup } from '@testing-library/react';
import { ThemeProvider } from 'styled-components';
import { describe, it, expect, afterEach } from 'vitest';
import {
  FOCUS_RING_WIDTH,
  FORCED_SYSTEM_COLORS,
  TOGGLE_FOCUS_RING_OFFSET,
} from '@waveform-playlist/core';
import { BaseControlButton } from '../styled/BaseControlButton';
import { darkTheme, defaultTheme } from '../wfpl-theme';

afterEach(cleanup);

/** The declarations of each rule of the button's own class, by selector (`&`). */
function rules(theme = defaultTheme): Map<string, string> {
  const { getByRole } = render(
    <ThemeProvider theme={theme}>
      <BaseControlButton aria-pressed={false}>Loop</BaseControlButton>
    </ThemeProvider>
  );
  const classes = [...getByRole('button').classList];
  const css = [...document.querySelectorAll('style')].map((s) => s.textContent ?? '').join('\n');
  const out = new Map<string, string>();
  const add = (text: string, prefix: string) => {
    for (const [, selector, body] of text.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      const name = classes.find((c) => selector.includes(`.${c}`));
      if (!name) continue;
      const declarations = body.trim().replace(/\s+/g, ' ').replace(/:\s*/g, ':');
      for (const one of selector.split(/,(?![^(]*\))/)) {
        out.set(prefix + one.trim().split(`.${name}`).join('&'), declarations);
      }
    }
  };
  const media = /@media \(forced-colors: active\)\s*\{((?:[^{}]*\{[^{}]*\})*)\s*\}/g;
  for (const [, body] of css.matchAll(media)) add(body, 'forced ');
  add(css.replace(media, ''), '');
  return out;
}

const ON = "&[aria-pressed='true']";
const OFF = "&:where([aria-pressed='false'])";

/** The classes, attributes and pseudo-classes a selector counts (`:where` counts nothing). */
const weight = (selector: string) =>
  (selector.replace(/:where\([^()]*\)/g, '').match(/&|\[|:(?!not)/g) ?? []).length;

describe('BaseControlButton as a toggle', () => {
  it.each([
    ['light', defaultTheme],
    ['dark', darkTheme],
  ])('off is outlined: the %s pair swapped, with a frame', (_name, theme) => {
    const { buttonBackground: fill, buttonText: word, buttonHoverBackground: hover } = theme;
    const all = rules(theme);
    expect(all.get(OFF)).toBe(
      `background:${word};color:${fill};box-shadow:inset 0 0 0 2px currentColor;`
    );
    expect(all.get(`${OFF}:hover:not(:disabled):not([aria-disabled='true'])`)).toBe(
      `background:${word};color:${hover};`
    );
    // On keeps the button's own fill. The ring is outside the fill of every button.
    expect([...all.keys()].filter((s) => /^&.*aria-pressed='true'/.test(s))).toEqual([]);
    expect(all.get('&:focus-visible')).toBe(
      `outline:${FOCUS_RING_WIDTH}px solid ${theme.textColor};outline-offset:${TOGGLE_FOCUS_RING_OFFSET}px;`
    );
  });

  it('on differs from off in forced colours, and rings a focus outside its fill', () => {
    const { pressedFill, pressedText, focusRing } = FORCED_SYSTEM_COLORS;
    const all = rules();
    // `!important`: an app's rule for the state can name any number of classes.
    expect(all.get(`forced ${ON}`)).toBe(
      `forced-color-adjust:none!important;color:${pressedText}!important;background:${pressedFill}!important;` +
        `border-color:${pressedFill}!important;`
    );
    expect(all.get(`forced ${ON}:focus-visible`)).toBe(
      `outline:2px solid ${focusRing}!important;outline-offset:1px!important;`
    );
  });

  it('unavailable: both states are dimmed and still differ', () => {
    const all = rules();
    const dim = (colour: string) => `color-mix(in srgb, ${colour} 40%, transparent)`;
    const { buttonBackground: fill, buttonText: word } = defaultTheme;
    expect(all.get(`${OFF}[aria-disabled='true']`)).toBe(
      `background:${dim(word)};color:${dim(fill)};`
    );
    expect(all.get(`forced ${ON}[aria-disabled='true']`)).toBe(
      'color:Canvas!important;background:GrayText!important;border-color:GrayText!important;'
    );
    const order = [...all.keys()];
    expect(order.indexOf(`${OFF}[aria-disabled='true']`)).toBeGreaterThan(order.indexOf(OFF));
    expect(order.indexOf(`forced ${ON}[aria-disabled='true']`)).toBeGreaterThan(
      order.indexOf(`forced ${ON}`)
    );
  });

  // An app's class (`className`, `styled(BaseControlButton)`) comes after the
  // button's own rules: it wins over a rule for off that weighs what the rule
  // it replaces does, and that rule has to follow the one it replaces.
  it.each([
    ['at rest', OFF, '&'],
    [
      'under the pointer',
      `${OFF}:hover:not(:disabled):not([aria-disabled='true'])`,
      "&:hover:not(:disabled):not([aria-disabled='true'])",
    ],
    ['disabled', `${OFF}:disabled`, '&:disabled'],
    ['aria-disabled', `${OFF}[aria-disabled='true']`, "&[aria-disabled='true']"],
  ])('off, %s, weighs what the rule it replaces does, and follows it', (_name, off, own) => {
    const order = [...rules().keys()];
    expect(order).toContain(own);
    expect(order.indexOf(off)).toBeGreaterThan(order.indexOf(own));
    expect(weight(off)).toBe(weight(own));
  });

  // The word's colour at full strength, dimmed once by the opacity.
  it("an app's content in an unavailable toggle takes that state's word colour", () => {
    const all = rules();
    const { buttonBackground: fill } = defaultTheme;
    const bodies = [...all].filter(([selector]) =>
      /^(forced )?:where\(.*\)\s*>\s*\*$/.test(selector)
    );
    const of = (state: string, forced: boolean) =>
      bodies
        .filter(
          ([s]) => s.startsWith('forced ') === forced && s.includes(`[aria-pressed='${state}']`)
        )
        .map(([, body]) => body);
    expect(of('false', false)).toEqual([`color:${fill};`]);
    expect(of('true', true)).toEqual(['color:Canvas;opacity:1;']);
  });
});
