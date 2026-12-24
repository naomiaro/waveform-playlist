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
import { FORCED_SYSTEM_COLORS, TOGGLE_FOCUS_RING_OFFSET } from '@waveform-playlist/core';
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
const OFF = "&[aria-pressed='false']";

describe('BaseControlButton as a toggle', () => {
  it.each([
    ['light', defaultTheme],
    ['dark', darkTheme],
  ])('off is outlined: the %s pair swapped, with a frame', (_name, theme) => {
    const { buttonBackground: fill, buttonText: word, buttonHoverBackground: hover } = theme;
    const all = rules(theme);
    expect(all.get(OFF)).toBe(
      `background:${word};color:${fill};box-shadow:inset 0 0 0 2px ${fill};`
    );
    expect(all.get(`${OFF}:hover:not(:disabled):not([aria-disabled='true'])`)).toBe(
      `background:${word};color:${hover};box-shadow:inset 0 0 0 2px ${hover};`
    );
    // On keeps the button's own fill, and the ring is outside it.
    expect(all.has(ON)).toBe(false);
    expect(all.get('&[aria-pressed]:focus-visible')).toBe(
      `outline-offset:${TOGGLE_FOCUS_RING_OFFSET}px;`
    );
  });

  it('on differs from off in forced colours, and rings a focus outside its fill', () => {
    const { pressedFill, pressedText, focusRing } = FORCED_SYSTEM_COLORS;
    const all = rules();
    const on = `forced-color-adjust:none;color:${pressedText};background:${pressedFill};`;
    expect(all.get(`forced ${ON}`)).toBe(on);
    expect(all.get(`forced ${ON}:hover:not(:disabled):not([aria-disabled='true'])`)).toBe(on);
    expect(all.get(`forced ${ON}:focus-visible`)).toBe(
      `outline:2px solid ${focusRing};outline-offset:1px;`
    );
  });

  it('unavailable: both states are dimmed and still differ', () => {
    const all = rules();
    const dim = (colour: string) => `color-mix(in srgb, ${colour} 40%, transparent)`;
    const { buttonBackground: fill, buttonText: word } = defaultTheme;
    expect(all.get(`${OFF}[aria-disabled='true']`)).toBe(
      `background:${dim(word)};color:${dim(fill)};box-shadow:inset 0 0 0 2px ${dim(fill)};`
    );
    expect(all.get(`forced ${ON}[aria-disabled='true']`)).toBe('color:Canvas;background:GrayText;');
    const order = [...all.keys()];
    expect(order.indexOf(`${OFF}[aria-disabled='true']`)).toBeGreaterThan(order.indexOf(OFF));
    expect(order.indexOf(`forced ${ON}[aria-disabled='true']`)).toBeGreaterThan(
      order.indexOf(`forced ${ON}`)
    );
  });
});
