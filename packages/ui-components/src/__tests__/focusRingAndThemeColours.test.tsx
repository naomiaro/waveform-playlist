// #1108: the controls turned the browser's focus ring off (`outline: none`)
// and drew a faint box-shadow in its place, 1.3 to 1.8:1 and gone in forced
// colours. They now keep the browser's ring.
//
// #818: a two-digit hex alpha was appended to theme colours, which gives
// invalid CSS (so no ring and no hover) when a theme colour is not hex. The
// translucent colours are color-mix now. The theme here is the default one
// with every colour as `rgb(…)`, a value a hex suffix breaks.
import React from 'react';
import { render, cleanup } from '@testing-library/react';
import { describe, it, expect, afterEach } from 'vitest';
import { ThemeProvider } from 'styled-components';
import { Button } from '../components/TrackControls/Button';
import { ReorderRail } from '../components/TrackControls/ReorderRail';
import { Slider } from '../components/TrackControls/Slider';
import { ClipHeader } from '../components/ClipHeader';
import { BaseButton } from '../styled/BaseButton';
import { BaseControlButton } from '../styled/BaseControlButton';
import { BaseInput } from '../styled/BaseInput';
import { BaseSelect } from '../styled/BaseSelect';
import { BaseSlider } from '../styled/BaseSlider';
import { defaultTheme, type WaveformTheme } from '../wfpl-theme';

afterEach(cleanup);

/** Every colour of the default theme as `rgb(…)`, the rest as it is. */
const rgbTheme: WaveformTheme = Object.fromEntries(
  Object.entries(defaultTheme).map(([key, value]) => [
    key,
    typeof value === 'string' && /^#[0-9a-f]{3,6}$/i.test(value) ? hexToRgb(value) : value,
  ])
) as unknown as WaveformTheme;

function hexToRgb(hex: string): string {
  const digits =
    hex.length === 4
      ? hex
          .slice(1)
          .split('')
          .map((d) => d + d)
      : (hex.slice(1).match(/../g) ?? []);
  return `rgb(${digits.map((d) => parseInt(d, 16)).join(', ')})`;
}

/** The text of every style element styled-components wrote. */
function css(): string {
  return Array.from(document.querySelectorAll('style'))
    .map((style) => style.textContent ?? '')
    .join('\n');
}

function renderControls() {
  return render(
    <ThemeProvider theme={rgbTheme}>
      <Button $variant="outline">Mute</Button>
      <Button $variant="danger">Mute</Button>
      <Button $variant="info">Solo</Button>
      <ReorderRail onMoveUp={() => {}} onMoveDown={() => {}} />
      <Slider aria-label="Volume" />
      <BaseButton>Base</BaseButton>
      <BaseControlButton>Play</BaseControlButton>
      <BaseInput aria-label="Input" />
      <BaseSelect aria-label="Select">
        <option>One</option>
      </BaseSelect>
      <BaseSlider aria-label="Master" />
      <ClipHeader clipId="c1" name="Clip" dragHandleProps={{ handleRef: () => {} }} />
    </ThemeProvider>
  );
}

describe('focus rings and theme colours', () => {
  it('no control turns the browser focus ring off', () => {
    renderControls();
    const text = css();
    expect(text.length).toBeGreaterThan(0);
    expect(text).not.toMatch(/outline:\s*(none|0)\b/);
  });

  it('no control draws a faint box-shadow ring on focus', () => {
    renderControls();
    const focusRules = Array.from(css().matchAll(/([^{}]*:focus[^{}]*)\{([^{}]*)\}/g));
    expect(focusRules.length).toBeGreaterThan(0);
    for (const [, selector, body] of focusRules) {
      expect(`${selector.trim()} { ${body.trim()} }`).not.toMatch(/box-shadow/);
    }
  });

  it('no theme colour gets a hex alpha appended', () => {
    renderControls();
    // `rgb(…)` followed by two hex digits: what `${colour}33` gave.
    expect(css()).not.toMatch(/\)[0-9a-f]{2}\b/i);
  });

  it("the clip header's hover mixes the theme colour at 87 %", () => {
    renderControls();
    expect(css()).toContain(
      `color-mix(in srgb, ${defaultTheme.clipHeaderBackgroundColor} 87%, transparent)`
    );
  });

  it('BaseSlider and BaseSelect ring a keyboard focus in Highlight in forced colours', () => {
    renderControls();
    const forced = Array.from(css().matchAll(/@media \(forced-colors: active\)\{([\s\S]*?)\}\}/g))
      .map((match) => match[1])
      .join('\n');
    const outlines = Array.from(
      forced.matchAll(/:focus-visible\{[^{}]*outline:\s*2px solid Highlight/g)
    );
    // One rule each: BaseSlider (and Slider, which extends it), BaseSelect.
    expect(outlines.length).toBeGreaterThanOrEqual(2);
  });
});
