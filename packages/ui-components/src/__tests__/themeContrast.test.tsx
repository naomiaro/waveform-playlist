// @vitest-environment jsdom
//
// The built-in themes meet WCAG 2.2 AA for the pairs #1110 found under it:
// text at 4.5:1 (1.4.3 Contrast (Minimum)), a slider thumb at 3:1 against
// what is next to it (1.4.11 Non-text Contrast). Each pair is the colour a
// component draws and the colour it is drawn on.
import './jsdom-polyfills'; // must be first
import React from 'react';
import { render, cleanup } from '@testing-library/react';
import { describe, it, expect, afterEach } from 'vitest';
import { ThemeProvider } from 'styled-components';
import { Button } from '../components/TrackControls/Button';
import { SegmentedVUMeter } from '../components/SegmentedVUMeter';
import { BaseSelect } from '../styled/BaseSelect';
import { BaseControlButton } from '../styled/BaseControlButton';
import { defaultTheme, darkTheme, type WaveformTheme } from '../wfpl-theme';

afterEach(cleanup);

/** sRGB channels of a `#rgb` or `#rrggbb` colour. */
function channels(hex: string): [number, number, number] {
  const digits = hex.replace('#', '');
  const full =
    digits.length === 3
      ? digits
          .split('')
          .map((d) => d + d)
          .join('')
      : digits;
  expect(full).toMatch(/^[0-9a-f]{6}$/i);
  return [0, 2, 4].map((at) => parseInt(full.slice(at, at + 2), 16)) as [number, number, number];
}

/** WCAG relative luminance. */
function luminance(hex: string): number {
  const [r, g, b] = channels(hex).map((value) => {
    const c = value / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

const THEMES: Array<[string, WaveformTheme]> = [
  ['default', defaultTheme],
  ['dark', darkTheme],
];

describe.each(THEMES)('the %s theme', (_name, theme) => {
  it('button text is 4.5:1 on the button and on its hover', () => {
    expect(contrast(theme.buttonText, theme.buttonBackground)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(theme.buttonText, theme.buttonHoverBackground)).toBeGreaterThanOrEqual(4.5);
  });

  it('the hover text of an unpressed track-control button (backgroundColor on textColor) is 4.5:1', () => {
    expect(contrast(theme.backgroundColor, theme.textColor)).toBeGreaterThanOrEqual(4.5);
  });

  it('an input placeholder is 4.5:1 on the input', () => {
    expect(contrast(theme.inputPlaceholder, theme.inputBackground)).toBeGreaterThanOrEqual(4.5);
  });

  it('a select arrow (drawn in inputText) is 3:1 on the input', () => {
    expect(contrast(theme.inputText, theme.inputBackground)).toBeGreaterThanOrEqual(3);
  });

  it('muted text (the VU meter labels) is 4.5:1 on the background', () => {
    expect(contrast(theme.textColorMuted, theme.backgroundColor)).toBeGreaterThanOrEqual(4.5);
  });

  it('a slider thumb is 3:1 against its track and the track-control backgrounds', () => {
    for (const next of [
      theme.sliderTrackColor,
      theme.surfaceColor,
      theme.backgroundColor,
      theme.selectedTrackControlsBackground,
      theme.inputBorder, // the track while the slider has focus
    ]) {
      expect(contrast(theme.sliderThumbColor, next), next).toBeGreaterThanOrEqual(3);
    }
  });
});

/** `#rrggbb` of a computed `rgb(r, g, b)` colour. */
function hexOf(rgb: string): string {
  const parts = rgb.match(/\d+/g);
  expect(parts).toHaveLength(3);
  return '#' + parts!.map((part) => Number(part).toString(16).padStart(2, '0')).join('');
}

describe('colours written outside the theme', () => {
  it.each(THEMES)(
    "a pressed Solo button (TrackControls' info variant) has white text at 4.5:1, and its fill is 3:1 on the surface (%s theme)",
    (_name, theme) => {
      const { getByRole } = render(
        <ThemeProvider theme={theme}>
          <Button $variant="info">Solo</Button>
        </ThemeProvider>
      );
      const style = getComputedStyle(getByRole('button', { name: 'Solo' }));
      const fill = hexOf(style.backgroundColor);
      expect(contrast(hexOf(style.color), fill)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(fill, theme.surfaceColor)).toBeGreaterThanOrEqual(3);
    }
  );
});

describe('components draw the theme keys the pairs above check', () => {
  it.each(THEMES)(
    "an unpressed Mute or Solo button (TrackControls' outline variant) draws its hover text in backgroundColor on textColor (%s theme)",
    (_name, theme) => {
      const { getByRole } = render(
        <ThemeProvider theme={theme}>
          <Button $variant="outline">Mute</Button>
        </ThemeProvider>
      );
      // jsdom applies no :hover: read this button's hover rule from the style
      // text (the style elements keep the rules of earlier tests' buttons).
      const css = Array.from(document.querySelectorAll('style'))
        .map((style) => style.textContent ?? '')
        .join('\n');
      const classes = Array.from(getByRole('button', { name: 'Mute' }).classList);
      const rule = classes
        .map(
          (name) =>
            css.match(
              new RegExp(`\\.${name}:hover:not\\(\\[aria-disabled=['"]true['"]\\]\\)\\{([^}]*)\\}`)
            )?.[1]
        )
        .find((found) => found !== undefined);
      expect(rule).toBeDefined();
      const text = rule!.match(/(?:^|;)color:([^;]*)/)?.[1].trim();
      const fill = rule!.match(/background-color:([^;]*)/)?.[1].trim();
      expect([text, fill]).toEqual([theme.backgroundColor, theme.textColor]);
      expect(contrast(text!, fill!)).toBeGreaterThanOrEqual(4.5);
    }
  );

  /**
   * The `background-image` styled-components wrote for a BaseSelect rendered
   * with `theme` (none: no provider), outside the forced-colours rule. Read
   * from the style sheet's text: jsdom's CSS parser drops a gradient whose
   * stops mix a colour and calc(), which a browser draws.
   */
  function arrowOf(theme?: WaveformTheme): string {
    const select = (
      <BaseSelect aria-label="Rate">
        <option>1</option>
      </BaseSelect>
    );
    const { getByRole } = render(
      theme ? <ThemeProvider theme={theme}>{select}</ThemeProvider> : select
    );
    const classes = Array.from(getByRole('combobox', { name: 'Rate' }).classList);
    const css = Array.from(document.querySelectorAll('style'))
      .map((style) => style.textContent ?? '')
      .join('\n');
    for (const name of classes) {
      const block = css.match(new RegExp(`\\.${name}\\{([^}]*)\\}`));
      const image = block?.[1].match(/background-image:([^;]*);/);
      if (image) return image[1];
    }
    throw new Error('no background-image written for the select');
  }

  /** The colour of each half of the arrow, as `#rrggbb` when it is an rgb() colour. */
  function arrowColours(image: string): string[] {
    const stops = image.matchAll(
      /(rgb\([^)]*\)|#[0-9a-f]+|var\([^)]*\)|[a-z]+) calc\(50% \+ 0\.5px\)/gi
    );
    return Array.from(stops, ([, colour]) => (colour.startsWith('rgb') ? hexOf(colour) : colour));
  }

  it.each(THEMES)("BaseSelect's arrow is drawn in inputText (%s theme)", (_name, theme) => {
    const image = arrowOf(theme);
    const expected = hexOf(rgbOf(theme.inputText));
    expect(arrowColours(image).map((c) => (c.startsWith('#') ? hexOf(rgbOf(c)) : c))).toEqual([
      expected,
      expected,
    ]);
    expect(image).not.toContain('url(');
  });

  it("BaseSelect's arrow follows an inputText written as a CSS variable", () => {
    // A gradient resolves var() in the page; an SVG image could not.
    expect(arrowColours(arrowOf({ ...darkTheme, inputText: 'var(--app-input-text)' }))).toEqual([
      'var(--app-input-text)',
      'var(--app-input-text)',
    ]);
  });

  it("BaseSelect's arrow is drawn in currentColor with no theme", () => {
    expect(arrowColours(arrowOf()).map((c) => c.toLowerCase())).toEqual([
      'currentcolor',
      'currentcolor',
    ]);
  });

  it.each(THEMES)(
    "SegmentedVUMeter's labels are textColorMuted with no labelColor (%s theme)",
    (_name, theme) => {
      const { getByText } = render(
        <ThemeProvider theme={theme}>
          <SegmentedVUMeter levels={[0.5]} channelLabels={['M']} />
        </ThemeProvider>
      );
      expect(hexOf(getComputedStyle(getByText('M')).color)).toBe(
        hexOf(rgbOf(theme.textColorMuted))
      );
    }
  );

  it("SegmentedVUMeter's labels follow a theme's own textColorMuted", () => {
    const { getByText } = render(
      <ThemeProvider theme={{ ...defaultTheme, textColorMuted: '#4a4a4a' }}>
        <SegmentedVUMeter levels={[0.5]} channelLabels={['M']} />
      </ThemeProvider>
    );
    expect(hexOf(getComputedStyle(getByText('M')).color)).toBe('#4a4a4a');
  });

  it("SegmentedVUMeter's labels are #666 (5.7:1 on white) with no theme and no labelColor", () => {
    const { getByText } = render(<SegmentedVUMeter levels={[0.5]} channelLabels={['M']} />);
    expect(hexOf(getComputedStyle(getByText('M')).color)).toBe('#666666');
  });

  it("BaseControlButton's colours with no theme colour give white text 4.5:1", () => {
    const { getByRole } = render(
      <ThemeProvider theme={{ ...defaultTheme, buttonBackground: '', buttonHoverBackground: '' }}>
        <BaseControlButton>Play</BaseControlButton>
      </ThemeProvider>
    );
    const style = getComputedStyle(getByRole('button', { name: 'Play' }));
    expect(hexOf(style.backgroundColor)).toBe('#0070e0');
    expect(contrast('#ffffff', hexOf(style.backgroundColor))).toBeGreaterThanOrEqual(4.5);
    // jsdom does not apply :hover; read the rule styled-components wrote.
    const button = getByRole('button', { name: 'Play' });
    const hover = Array.from(document.styleSheets)
      .flatMap((sheet) => Array.from(sheet.cssRules))
      .filter((rule): rule is CSSStyleRule => rule instanceof CSSStyleRule)
      .find(
        (rule) =>
          rule.selectorText.includes(':hover') &&
          Array.from(button.classList).some((name) => rule.selectorText.includes(`.${name}`))
      );
    expect(hover?.style.background).toBeTruthy();
    const hoverFill = hexOf(hover!.style.background);
    expect(hoverFill).toBe('#005bb5');
    expect(contrast('#ffffff', hoverFill)).toBeGreaterThanOrEqual(4.5);
  });

  it("SegmentedVUMeter's labelColor wins over the theme", () => {
    const { getByText } = render(
      <ThemeProvider theme={defaultTheme}>
        <SegmentedVUMeter levels={[0.5]} channelLabels={['M']} labelColor="#123456" />
      </ThemeProvider>
    );
    expect(hexOf(getComputedStyle(getByText('M')).color)).toBe('#123456');
  });
});

/** `rgb(r, g, b)` of a `#rgb` or `#rrggbb` colour. */
function rgbOf(hex: string): string {
  return `rgb(${channels(hex).join(', ')})`;
}
