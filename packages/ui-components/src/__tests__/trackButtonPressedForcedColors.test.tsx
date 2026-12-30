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
import { forcedRules } from './helpers/forcedRules';

afterEach(cleanup);

const PRESSED =
  `forced-color-adjust: none!important; color: ${FORCED_SYSTEM_COLORS.pressedText}!important; ` +
  `background: ${FORCED_SYSTEM_COLORS.pressedFill}!important; ` +
  `border-color: ${FORCED_SYSTEM_COLORS.pressedFill}!important`;

/** Every button's ring, before the rules of a pressed one. */
const RING = `outline-color: ${FORCED_SYSTEM_COLORS.focusRing}!important`;

const FOCUSED = `outline: 2px solid ${FORCED_SYSTEM_COLORS.focusRing}!important; outline-offset: 1px!important`;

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
      expect(rules.map((r) => r.declarations)).toEqual([RING, PRESSED, FOCUSED]);
      // !important: the rule for the pointer over it does not win either.
      expect(rules[1].selector.replace(/\.[\w-]+/g, '&').trim()).toBe("&[aria-pressed='true']");
      expect(rules[2].selector.replace(/\.[\w-]+/g, '&').trim()).toBe(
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
          "&[aria-pressed='true']:disabled,&[aria-pressed='true'][aria-disabled='true']"
      );
      expect(pressedAt).toBeGreaterThanOrEqual(0);
      expect(unavailableAt).toBeGreaterThan(pressedAt);
      expect(rules[unavailableAt].declarations).toBe(
        'color: Canvas!important; background: GrayText!important; border-color: GrayText!important'
      );
    });
  }
);
