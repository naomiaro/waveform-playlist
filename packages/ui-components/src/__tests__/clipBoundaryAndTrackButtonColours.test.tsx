// #818: the trim handles, the pressed Mute and Solo and the remove glyph take
// their colours from the theme, as `<daw-editor>`'s do from its `--daw-*`
// properties, and both editors draw them the same way: the handle a solid
// line and a band of its colour at core's shares, over the clip header; a
// pressed Mute or Solo keeps its fill under the pointer; the remove glyph a
// solid muted colour at rest.
import './jsdom-polyfills'; // must be first
import React from 'react';
import { render, cleanup, screen } from '@testing-library/react';
import { describe, it, expect, afterEach } from 'vitest';
import { ThemeProvider } from 'styled-components';
import {
  CLIP_BOUNDARY_DRAG_SHARE,
  CLIP_BOUNDARY_HOVER_SHARE,
  FORCED_COLORS_QUERY,
  FORCED_SYSTEM_COLORS,
} from '@waveform-playlist/core';
import { ClipBoundary } from '../components/ClipBoundary';
import { ClipHeader } from '../components/ClipHeader';
import { Button } from '../components/TrackControls/Button';
import { CloseButton } from '../components/TrackControls/CloseButton';
import { Slider } from '../components/TrackControls/Slider';
import { SliderWrapper } from '../components/TrackControls/SliderWrapper';
import { ReorderRail } from '../components/TrackControls/ReorderRail';
import { defaultTheme, type WaveformTheme } from '../wfpl-theme';

afterEach(cleanup);

/** The text of every style element styled-components wrote. */
function css(): string {
  return Array.from(document.querySelectorAll('style'))
    .map((style) => style.textContent ?? '')
    .join('\n');
}

/** The bodies of the rules whose selector is one of `element`'s classes followed by `suffix`. */
function rulesOf(element: Element, suffix: string): string[] {
  const text = css();
  const escaped = suffix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return Array.from(element.classList).flatMap((name) =>
    Array.from(text.matchAll(new RegExp(`\\.${name}${escaped}\\{([^}]*)\\}`, 'g')), (m) => m[1])
  );
}

const mix = (colour: string, share: number) =>
  `color-mix(in srgb, ${colour} ${share}%, transparent)`;

function renderHandle(theme: Partial<WaveformTheme>, isDragging = false) {
  const { container } = render(
    // A theme without some keys, as an app's may be.
    <ThemeProvider theme={theme as WaveformTheme}>
      <ClipBoundary clipId="c1" edge="left" dragHandleProps={{ ref: () => {}, isDragging }} />
    </ThemeProvider>
  );
  return container.querySelector('[data-boundary-edge="left"]')!;
}

const LINE = 'rgb(10, 20, 30)';

describe('ClipBoundary colours', () => {
  it("draws nothing at rest, and under the pointer a line of the theme's colour over a band at core's hover share", () => {
    const handle = renderHandle({ ...defaultTheme, clipBoundaryColor: LINE });
    const style = getComputedStyle(handle);
    expect(['transparent', 'rgba(0, 0, 0, 0)']).toContain(style.backgroundColor);
    const hover = rulesOf(handle, ':hover').join(';');
    expect(hover).toContain(`background:${mix(LINE, CLIP_BOUNDARY_HOVER_SHARE)}`);
    expect(hover).toContain(`border-left:2px solid ${LINE}`);
  });

  it("draws a drag, and a press, at core's drag share with the same line", () => {
    const dragged = renderHandle({ ...defaultTheme, clipBoundaryColor: LINE }, true);
    const own = rulesOf(dragged, '').join(';');
    expect(own).toContain(`background:${mix(LINE, CLIP_BOUNDARY_DRAG_SHARE)}`);
    expect(own).toContain(`border-left:2px solid ${LINE}`);
    const active = rulesOf(dragged, ':active').join(';');
    expect(active).toContain(`background:${mix(LINE, CLIP_BOUNDARY_DRAG_SHARE)}`);
    expect(active).toContain(`border-left:2px solid ${LINE}`);
  });

  it("falls back to defaultTheme's colour for a theme without the key", () => {
    const { clipBoundaryColor: _omitted, ...rest } = defaultTheme;
    const handle = renderHandle(rest);
    expect(rulesOf(handle, ':hover').join(';')).toContain(
      `border-left:2px solid ${defaultTheme.clipBoundaryColor}`
    );
  });

  it('is drawn over the clip header, as on <daw-editor>', () => {
    const handle = renderHandle(defaultTheme);
    render(
      <ThemeProvider theme={defaultTheme}>
        <ClipHeader clipId="c1" name="Clip" dragHandleProps={{ handleRef: () => {} }} />
      </ThemeProvider>
    );
    const header = screen.getByRole('button', { name: /Clip/ });
    const zOf = (element: Element) =>
      Number(
        rulesOf(element, '')
          .join(';')
          .match(/z-index:(\d+)/)?.[1]
      );
    expect(zOf(handle)).toBeGreaterThan(zOf(header.closest('[data-clip-id]') ?? header));
  });

  it("in forced colours its line and band are core's clipBoundary system colour", () => {
    renderHandle(defaultTheme, true);
    const query = FORCED_COLORS_QUERY.replace(/[()]/g, '\\$&');
    const block = css().match(new RegExp(`@media ${query}\\{([\\s\\S]*?\\})\\}`))?.[1] ?? '';
    expect(block).toContain('forced-color-adjust:none');
    expect(block).toContain(`2px solid ${FORCED_SYSTEM_COLORS.clipBoundary}`);
    expect(block).toContain(mix(FORCED_SYSTEM_COLORS.clipBoundary, CLIP_BOUNDARY_HOVER_SHARE));
    expect(block).toContain(mix(FORCED_SYSTEM_COLORS.clipBoundary, CLIP_BOUNDARY_DRAG_SHARE));
  });
});

const BUTTON_THEME: WaveformTheme = {
  ...defaultTheme,
  muteButtonColor: 'rgb(1, 2, 3)',
  soloButtonColor: 'rgb(4, 5, 6)',
  pressedButtonTextColor: 'rgb(7, 8, 9)',
  removeButtonHoverColor: 'rgb(11, 12, 13)',
  textColorMuted: 'rgb(14, 15, 16)',
};

describe('pressed Mute and Solo colours', () => {
  it.each([
    ['danger', 'Mute', 'rgb(1, 2, 3)'],
    ['info', 'Solo', 'rgb(4, 5, 6)'],
  ] as const)(
    "the %s variant is the theme's fill with the pressed text, and keeps them under the pointer",
    (variant, name, fill) => {
      render(
        <ThemeProvider theme={BUTTON_THEME}>
          <Button $variant={variant}>{name}</Button>
        </ThemeProvider>
      );
      const button = screen.getByRole('button', { name });
      const style = getComputedStyle(button);
      expect(style.backgroundColor).toBe(fill);
      expect(style.color).toBe('rgb(7, 8, 9)');
      // No hover rule of its own: under the pointer it keeps the fill.
      expect(rulesOf(button, ":hover:not([aria-disabled='true'])")).toEqual([]);
    }
  );

  it("falls back to defaultTheme's colours for a theme without the keys", () => {
    const { muteButtonColor: _m, pressedButtonTextColor: _t, ...rest } = defaultTheme;
    render(
      <ThemeProvider theme={rest}>
        <Button $variant="danger">Mute</Button>
      </ThemeProvider>
    );
    const style = getComputedStyle(screen.getByRole('button', { name: 'Mute' }));
    expect(style.backgroundColor).toBe('rgb(220, 53, 69)');
    expect(style.color).toBe('rgb(255, 255, 255)');
  });
});

describe('the remove button colours', () => {
  it('is a solid textColorMuted at rest, with no opacity, and removeButtonHoverColor under the pointer', () => {
    render(
      <ThemeProvider theme={BUTTON_THEME}>
        <CloseButton onClick={() => {}} />
      </ThemeProvider>
    );
    const button = screen.getByRole('button', { name: 'Remove track' });
    const own = rulesOf(button, '').join(';');
    expect(own).toContain('color:rgb(14, 15, 16)');
    expect(own).not.toMatch(/opacity/);
    expect(rulesOf(button, ':hover').join(';')).toContain('color:rgb(11, 12, 13)');
  });

  it("falls back to defaultTheme's colours for a theme without the keys", () => {
    const { removeButtonHoverColor: _r, ...rest } = defaultTheme;
    render(
      <ThemeProvider theme={rest}>
        <CloseButton onClick={() => {}} />
      </ThemeProvider>
    );
    const button = screen.getByRole('button', { name: 'Remove track' });
    expect(rulesOf(button, ':hover').join(';')).toContain(
      `color:${defaultTheme.removeButtonHoverColor}`
    );
  });
});

describe('track slider and the parts around it', () => {
  const RING = 'rgb(1, 2, 3)';
  const TEXT = 'rgb(4, 5, 6)';
  const MUTED = 'rgb(7, 8, 9)';
  const theme = { ...defaultTheme, inputBackground: RING, textColor: TEXT, textColorMuted: MUTED };

  it('rings the thumb with inputBackground, focused or not, and keeps the track colour on focus', () => {
    const { container } = render(
      <ThemeProvider theme={theme}>
        <Slider aria-label="Volume" />
      </ThemeProvider>
    );
    const input = container.querySelector('input')!;
    for (const pseudo of ['::-webkit-slider-thumb', '::-moz-range-thumb']) {
      expect(rulesOf(input, pseudo).join(';')).toContain(`border:2px solid ${RING}`);
      // Only the forced-colours block rings a focused thumb (in Highlight).
      expect(rulesOf(input, `:focus${pseudo}`).join(';')).not.toContain(TEXT);
    }
    for (const pseudo of ['::-webkit-slider-runnable-track', '::-moz-range-track']) {
      expect(rulesOf(input, `:focus${pseudo}`).join(';')).not.toContain(defaultTheme.inputBorder);
    }
  });

  it("draws the speaker icons and the L / R words in the theme's text colour", () => {
    const { container } = render(
      <ThemeProvider theme={theme}>
        <SliderWrapper>L</SliderWrapper>
      </ThemeProvider>
    );
    expect(getComputedStyle(container.firstElementChild!).color).toBe(TEXT);
  });

  it('draws the reorder rail in textColorMuted at rest, with no opacity', () => {
    const { container } = render(
      <ThemeProvider theme={theme}>
        <ReorderRail onMoveUp={() => {}} onMoveDown={() => {}} />
      </ThemeProvider>
    );
    const rail = container.firstElementChild!;
    const style = getComputedStyle(rail);
    expect(style.color).toBe(MUTED);
    expect(['', '1']).toContain(style.opacity);
    expect(rulesOf(rail, ':focus-within').join(';')).toContain(`color:${TEXT}`);
  });
});
