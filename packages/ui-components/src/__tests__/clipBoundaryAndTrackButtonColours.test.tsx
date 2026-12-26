// #818: the trim handles, the pressed Mute and Solo and the remove glyph take
// their colours from the theme, as `<daw-editor>`'s do from its `--daw-*`
// properties, and both editors draw them the same way: the handle a solid
// line alone, wider while dragged (core's widths), over the clip header; a
// pressed Mute or Solo keeps its fill under the pointer; the remove glyph a
// solid muted colour at rest.
import './jsdom-polyfills'; // must be first
import React from 'react';
import { render, cleanup, screen } from '@testing-library/react';
import { describe, it, expect, afterEach } from 'vitest';
import { ThemeProvider } from 'styled-components';
import {
  CLIP_BOUNDARY_DRAG_LINE_WIDTH,
  CLIP_BOUNDARY_LINE_WIDTH,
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
  const L = CLIP_BOUNDARY_LINE_WIDTH;
  const D = CLIP_BOUNDARY_DRAG_LINE_WIDTH;

  it("draws nothing at rest, and under the pointer only a line of the theme's colour at core's line width", () => {
    const handle = renderHandle({ ...defaultTheme, clipBoundaryColor: LINE });
    const style = getComputedStyle(handle);
    expect(['transparent', 'rgba(0, 0, 0, 0)']).toContain(style.backgroundColor);
    const hover = rulesOf(handle, ':hover').join(';');
    expect(hover).toContain(`border-left:${L}px solid ${LINE}`);
    // No band beside the line, at rest, under the pointer or dragged.
    expect(hover).not.toContain('background');
    expect(rulesOf(handle, '').join(';')).not.toContain('background');
    const dragged = renderHandle({ ...defaultTheme, clipBoundaryColor: LINE }, true);
    for (const suffix of ['', ':hover']) {
      expect(rulesOf(dragged, suffix).join(';')).not.toContain('background');
    }
  });

  it("draws a drag as the same line at core's drag width, also under the pointer", () => {
    const dragged = renderHandle({ ...defaultTheme, clipBoundaryColor: LINE }, true);
    expect(rulesOf(dragged, '').join(';')).toContain(`border-left:${D}px solid ${LINE}`);
    expect(rulesOf(dragged, ':hover').join(';')).toContain(`border-left:${D}px solid ${LINE}`);
    expect(rulesOf(dragged, '').join(';')).not.toContain('color-mix');
    expect(D).toBeGreaterThan(L);
  });

  it('keeps the hover look on a press that has not started a drag, as <daw-editor>', () => {
    const pressed = renderHandle({ ...defaultTheme, clipBoundaryColor: LINE });
    // Only the drag state (dnd-kit's, past its activation distance) widens the line.
    expect(rulesOf(pressed, ':active')).toEqual([]);
    for (const suffix of ['', ':hover']) {
      expect(rulesOf(pressed, suffix).join(';')).not.toContain(`${D}px solid`);
    }
  });

  it('keeps its box when the line widens: the border is inside the 8 px', () => {
    const dragged = renderHandle(defaultTheme, true);
    expect(rulesOf(dragged, '').join(';')).toContain('box-sizing:border-box');
  });

  it("falls back to defaultTheme's colour for a theme without the key, or with it empty", () => {
    const { clipBoundaryColor: _omitted, ...rest } = defaultTheme;
    for (const theme of [rest, { ...defaultTheme, clipBoundaryColor: '' }]) {
      const handle = renderHandle(theme);
      expect(rulesOf(handle, ':hover').join(';')).toContain(
        `border-left:${L}px solid ${defaultTheme.clipBoundaryColor}`
      );
      cleanup();
    }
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

  it("in forced colours its line is core's clipBoundary system colour, at both widths", () => {
    const query = FORCED_COLORS_QUERY.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    // The rules of `element`'s classes inside the forced-colours blocks.
    const forcedRulesOf = (element: Element) => {
      const blocks = Array.from(
        css().matchAll(new RegExp(`@media ${query}\\{((?:[^{}]*\\{[^}]*\\})*)\\}`, 'g')),
        (m) => m[1]
      ).join('');
      return Array.from(element.classList)
        .flatMap((name) =>
          Array.from(
            blocks.matchAll(new RegExp(`\\.${name}(:hover)?\\{([^}]*)\\}`, 'g')),
            (m) => `${m[1] ?? ''}{${m[2]}}`
          )
        )
        .join('');
    };
    const colour = FORCED_SYSTEM_COLORS.clipBoundary;
    const hovered = forcedRulesOf(renderHandle(defaultTheme));
    expect(hovered).toContain('forced-color-adjust:none');
    expect(hovered).toContain(`:hover{border-left:${L}px solid ${colour}`);
    expect(hovered).not.toContain(`${D}px solid`);
    const dragged = forcedRulesOf(renderHandle(defaultTheme, true));
    expect(dragged).toContain(`:hover{border-left:${D}px solid ${colour}`);
    expect(dragged).toContain(`{forced-color-adjust:none;border-left:${D}px solid ${colour}`);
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
  it("falls back to defaultTheme's Mute fill for the key set empty", () => {
    render(
      <ThemeProvider theme={{ ...defaultTheme, muteButtonColor: '' }}>
        <Button $variant="danger">Mute</Button>
      </ThemeProvider>
    );
    const style = getComputedStyle(screen.getByRole('button', { name: 'Mute' }));
    expect(style.backgroundColor).toBe('rgb(220, 53, 69)');
  });

  it("falls back to defaultTheme's colours for keys set empty", () => {
    const theme = { ...defaultTheme, soloButtonColor: '', pressedButtonTextColor: '' };
    render(
      <ThemeProvider theme={theme}>
        <Button $variant="info">Solo</Button>
      </ThemeProvider>
    );
    const style = getComputedStyle(screen.getByRole('button', { name: 'Solo' }));
    expect(style.backgroundColor).toBe('rgb(18, 130, 147)');
    expect(style.color).toBe('rgb(255, 255, 255)');
  });
});

describe('the remove button colours', () => {
  const HOVER = `:hover:not([aria-disabled='true'])`;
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
    expect(rulesOf(button, HOVER).join(';')).toContain('color:rgb(11, 12, 13)');
  });

  it("falls back to defaultTheme's colours for a theme without the keys", () => {
    const { removeButtonHoverColor: _r, ...rest } = defaultTheme;
    render(
      <ThemeProvider theme={rest}>
        <CloseButton onClick={() => {}} />
      </ThemeProvider>
    );
    const button = screen.getByRole('button', { name: 'Remove track' });
    expect(rulesOf(button, HOVER).join(';')).toContain(
      `color:${defaultTheme.removeButtonHoverColor}`
    );
  });
  it("falls back to defaultTheme's colours for keys set empty", () => {
    const theme = { ...defaultTheme, removeButtonHoverColor: '', textColorMuted: '' };
    render(
      <ThemeProvider theme={theme}>
        <CloseButton onClick={() => {}} />
      </ThemeProvider>
    );
    const button = screen.getByRole('button', { name: 'Remove track' });
    expect(rulesOf(button, '').join(';')).toContain(`color:${defaultTheme.textColorMuted}`);
    expect(rulesOf(button, HOVER).join(';')).toContain(
      `color:${defaultTheme.removeButtonHoverColor}`
    );
  });

  it('unavailable, it is dimmed through its colour, not its opacity', () => {
    render(
      <ThemeProvider theme={BUTTON_THEME}>
        <CloseButton onClick={() => {}} aria-disabled />
      </ThemeProvider>
    );
    const button = screen.getByRole('button', { name: 'Remove track' });
    const rules = rulesOf(button, `[aria-disabled='true']`).join(';');
    expect(rules).toContain('color:color-mix(in srgb, rgb(14, 15, 16) 30%, transparent)');
    expect(rules).not.toMatch(/opacity/);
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
      // The track slider's own thumb rule (its 14 px size), not BaseSlider's.
      const own = rulesOf(input, pseudo).filter((body) => body.includes('width:14px'));
      expect(own.length, pseudo).toBeGreaterThan(0);
      for (const body of own) expect(body).toContain(`border:2px solid ${RING}`);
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
    // The button under the pointer or with the focus: its glyph, and no fill,
    // which its inset focus ring would lie on.
    const moveDown = rail.lastElementChild!;
    const rulesWith = (state: string) =>
      Array.from(css().matchAll(/([^{}]+)\{([^}]*)\}/g))
        .filter(([, selector]) =>
          Array.from(moveDown.classList).some((name) => selector.includes(`.${name}${state}`))
        )
        .map(([, , body]) => body)
        .join(';');
    expect(rulesWith(':focus-visible')).toContain(`color:${TEXT}`);
    expect(rulesWith(':hover')).toContain(`color:${TEXT}`);
    expect(rulesWith(':hover')).not.toContain('background');
  });
});
