// #493: in forced colours the browser paints a pressed and an unpressed
// toggle (Mute, Solo) in the same button colours, so the state was lost. A
// pressed button opts out and takes core's pressed colours, also under the
// pointer; an unpressed one keeps the browser's. The opt-out also keeps the
// browser's focus ring in its normal colour, on the button's edge over the
// fill: a keyboard focus on a pressed button rings it in core's focusRing
// colour, outside the button.
import React from 'react';
import { render, cleanup } from '@testing-library/react';
import { ThemeProvider } from 'styled-components';
import { describe, it, expect, afterEach } from 'vitest';
import { FORCED_SYSTEM_COLORS } from '@waveform-playlist/core';
import { Button } from '../components/TrackControls/Button';
import { defaultTheme } from '../wfpl-theme';

afterEach(cleanup);

/** The selectors and declarations of the forced-colours rules for `el`'s classes. */
function forcedRules(el: Element): { selector: string; declarations: string }[] {
  const css = [...document.querySelectorAll('style')].map((s) => s.textContent ?? '').join('\n');
  const out: { selector: string; declarations: string }[] = [];
  const media = /@media \(forced-colors: active\)\s*\{((?:[^{}]*\{[^{}]*\})*)\s*\}/g;
  for (const [, body] of css.matchAll(media)) {
    for (const [, selector, declarations] of body.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      const classes = [...selector.matchAll(/\.([\w-]+)/g)].map((m) => m[1]);
      if (classes.length > 0 && classes.every((c) => el.classList.contains(c))) {
        out.push({
          selector: selector.trim(),
          declarations: declarations
            .split(';')
            .map((d) => d.trim().replace(/\s*:\s*/, ': '))
            .filter(Boolean)
            .join('; '),
        });
      }
    }
  }
  return out;
}

const PRESSED =
  `forced-color-adjust: none; color: ${FORCED_SYSTEM_COLORS.pressedText}; ` +
  `background-color: ${FORCED_SYSTEM_COLORS.pressedFill}; border-color: ${FORCED_SYSTEM_COLORS.pressedFill}`;

const FOCUSED = `outline: 2px solid ${FORCED_SYSTEM_COLORS.focusRing}; outline-offset: 1px`;

describe.each(['danger', 'info', 'outline'] as const)(
  'forced colours: a %s track button',
  (variant) => {
    it('takes the pressed colours while aria-pressed is true, and under the pointer', () => {
      const { getByRole } = render(
        <ThemeProvider theme={defaultTheme}>
          <Button $variant={variant} aria-pressed>
            M
          </Button>
        </ThemeProvider>
      );
      // The rules for the available button (an unavailable one's, #1108,
      // are checked below).
      const rules = forcedRules(getByRole('button')).filter(
        (r) => !/aria-disabled='true'\]/.test(r.selector.replace(/:not\([^)]*\)/g, ''))
      );
      expect(rules.map((r) => r.declarations)).toEqual([PRESSED, FOCUSED]);
      const selectors = rules[0].selector.split(',').map((s) => s.replace(/\.[\w-]+/g, '&').trim());
      expect(selectors).toEqual([
        "&[aria-pressed='true']",
        "&[aria-pressed='true']:hover:not([aria-disabled='true'])",
      ]);
      expect(rules[1].selector.replace(/\.[\w-]+/g, '&').trim()).toBe(
        "&[aria-pressed='true']:focus-visible"
      );
    });

    it('a pressed button that is unavailable is a GrayText fill under Canvas, after the pressed rule', () => {
      const { getByRole } = render(
        <ThemeProvider theme={defaultTheme}>
          <Button $variant={variant} aria-pressed aria-disabled="true">
            M
          </Button>
        </ThemeProvider>
      );
      const rules = forcedRules(getByRole('button'));
      const pressedAt = rules.findIndex((r) => r.declarations === PRESSED);
      const unavailableAt = rules.findIndex(
        (r) =>
          r.selector.replace(/\.[\w-]+/g, '&').trim() ===
          "&[aria-pressed='true'][aria-disabled='true']"
      );
      expect(pressedAt).toBeGreaterThanOrEqual(0);
      expect(unavailableAt).toBeGreaterThan(pressedAt);
      expect(rules[unavailableAt].declarations).toBe(
        'color: Canvas; background-color: GrayText; border-color: GrayText'
      );
    });
  }
);
