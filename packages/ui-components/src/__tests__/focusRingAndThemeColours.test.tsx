// #1108: the controls turned the browser's focus ring off (`outline: none`)
// and drew a faint box-shadow in its place (1.3 to 2.4:1 on the stem-tracks
// buttons, and gone in forced colours, which drop box-shadows). They draw an
// outline in the theme's text colour instead, not the browser's ring, which
// WebKit paints under 3:1 in our runs; and an unavailable control (`aria-disabled`, which
// keeps focus) dims its content, not itself: an opacity fades the ring too.
//
// #818: a two-digit hex alpha was appended to theme colours, which gives
// invalid CSS (so no ring and no hover) when a theme colour is not hex. The
// translucent colours are color-mix now. The theme here is the default one
// with every colour as `rgb(…)`, a value a hex suffix breaks.
import React from 'react';
import { render, cleanup, fireEvent, screen } from '@testing-library/react';
import { describe, it, expect, afterEach } from 'vitest';
import { ThemeProvider } from 'styled-components';
import { Button } from '../components/TrackControls/Button';
import { ReorderRail } from '../components/TrackControls/ReorderRail';
import { Slider } from '../components/TrackControls/Slider';
import { ClipHeader } from '../components/ClipHeader';
import { CloseButton } from '../components/TrackControls/CloseButton';
import { TrackMenu } from '../components/TrackMenu';
import { BaseButton } from '../styled/BaseButton';
import { BaseCheckbox } from '../styled/BaseCheckbox';
import { BaseControlButton } from '../styled/BaseControlButton';
import { BaseInput } from '../styled/BaseInput';
import { BaseSelect } from '../styled/BaseSelect';
import { BaseSlider } from '../styled/BaseSlider';
import {
  FOCUS_RING_WIDTH,
  INSET_FOCUS_RING_OFFSET,
  TOGGLE_FOCUS_RING_OFFSET,
  UNAVAILABLE_TRACK_BUTTON_SHARE,
  UNAVAILABLE_TRANSPORT_BUTTON_SHARE,
} from '@waveform-playlist/core';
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
      <Button $variant="outline" aria-disabled="true">
        Mute
      </Button>
      <Button $variant="danger" aria-disabled="true">
        Mute
      </Button>
      <Button $variant="info" aria-disabled="true">
        Solo
      </Button>
      <ReorderRail onMoveUp={() => {}} onMoveDown={() => {}} upDisabled />
      <CloseButton onClick={() => {}} />
      <TrackMenu
        items={[
          { id: 'a', content: 'A' },
          { id: 'b', content: 'B' },
        ]}
      />
      <Slider aria-label="Volume" />
      <BaseButton>Base</BaseButton>
      <BaseButton aria-disabled="true">Base</BaseButton>
      <BaseControlButton>Play</BaseControlButton>
      <BaseControlButton aria-disabled="true">Stop</BaseControlButton>
      <BaseInput aria-label="Input" />
      <BaseCheckbox type="checkbox" aria-label="Checkbox" />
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
    expect(text).not.toMatch(/outline(-style)?:\s*(none|0)\b|outline-width:\s*0\b/);
  });

  it('an unavailable control dims its content, not itself', () => {
    renderControls();
    // Every rule for an unavailable control, but those for its children
    // (`[aria-disabled='true'] > *`, the reorder rail's icon).
    const rules = Array.from(css().matchAll(/([^{}]*aria-disabled[^{}]*)\{([^{}]*)\}/g)).filter(
      ([, selector]) => !/>\s*\*\s*$/.test(selector.trim())
    );
    expect(rules.length).toBeGreaterThan(0);
    for (const [, selector, body] of rules) {
      expect(`${selector.trim()} { ${body.trim()} }`).not.toMatch(/opacity/);
    }
    // The variants' colours at a share, the rail's icon faded.
    expect(css()).toContain(
      `color-mix(in srgb, ${rgbTheme.textColor} ${UNAVAILABLE_TRACK_BUTTON_SHARE}%, transparent)`
    );
    expect(css()).toMatch(/aria-disabled=['"]true['"]\]>\*\{opacity:0\.3;\}/);
  });

  // What an app passes into an unavailable button (an icon, an image) is
  // dimmed at the button's share by an opacity of its own, as dawcore dims
  // slotted content (maintainer, 2026-12-14): the button's ring stays full.
  // It takes the button's full colour, so a child in currentColor is not
  // dimmed twice, and the selector has no specificity (`:where`), so an
  // app's own rule for the child wins.
  it("an app's content in an unavailable button is dimmed by its own opacity", () => {
    renderControls();
    const childRules = Array.from(css().matchAll(/([^{}]*aria-disabled[^{}]*)\{([^{}]*)\}/g))
      .filter(([, selector]) => />\s*\*\s*$/.test(selector.trim()))
      .map(([, selector, body]) => ({ selector: selector.trim(), body }))
      // The reorder rail's icon rule is checked above.
      .filter(({ selector }) => selector.startsWith(':where('));
    const at = (opacity: string) =>
      childRules.filter(({ body }) => new RegExp(`opacity:\\s*${opacity}\\b`).test(body));
    // Button's three variants at core's share (30 %, as dawcore's track
    // buttons), in the variant's full text colour.
    expect(at('0.3').map(({ body }) => body.match(/color:\s*([^;]+)/)?.[1].trim())).toEqual(
      expect.arrayContaining([rgbTheme.pressedButtonTextColor, rgbTheme.textColor])
    );
    expect(at('0.3').length).toBeGreaterThanOrEqual(3);
    // BaseButton at 60 %; BaseControlButton (the transport buttons) at
    // core's transport share, 40 %, as dawcore's transport buttons.
    expect(at('0.6').length).toBeGreaterThanOrEqual(1);
    expect(at('0.4').length).toBeGreaterThanOrEqual(1);
    expect(
      [...at('0.6'), ...at('0.4')].map(({ body }) => body.match(/color:\s*([^;]+)/)?.[1].trim())
    ).toEqual(expect.arrayContaining([rgbTheme.buttonText]));
    expect(css()).toContain(
      `color-mix(in srgb, ${rgbTheme.buttonText} ${UNAVAILABLE_TRANSPORT_BUTTON_SHARE}%, transparent)`
    );
    for (const { selector, body } of [...at('0.3'), ...at('0.6'), ...at('0.4')]) {
      expect(selector).toMatch(/^:where\(/);
      expect(body).toMatch(/(^|;)\s*color:/);
    }
  });

  // In forced colours GrayText (or Canvas, on a pressed one) is the
  // dimming: the children's own opacity is lifted, or they would be dimmed
  // twice.
  it("in forced colours an unavailable button's children are not dimmed twice", () => {
    renderControls();
    const forced = Array.from(css().matchAll(/@media \(forced-colors: active\)\{([\s\S]*?)\}\}/g))
      .map((match) => `${match[1]}}`)
      .join('\n');
    const childRules = Array.from(
      forced.matchAll(/([^{}]*aria-disabled[^{}]*>\s*\*)\s*\{([^{}]*)\}/g)
    );
    // Button's three variants (GrayText, and Canvas on a pressed one), BaseButton, BaseControlButton.
    expect(childRules.length).toBeGreaterThanOrEqual(5);
    for (const [, selector, body] of childRules) {
      expect(`${selector.trim()} { ${body} }`).toMatch(/opacity:\s*1\b/);
    }
  });

  // One ring for every control, and none left with the browser's. A filled
  // button's is off its fill, which can be the ring's colour (Mute's hover); a
  // track control at the panel's edge has it inside, where nothing cuts it.
  it("every control has a ring in the theme's text colour", () => {
    const { container } = renderControls();
    const offsets = Array.from(container.querySelectorAll('button, input, select')).map((el) => {
      // The last rule wins the offset (the track slider extends BaseSlider).
      const own = Array.from(css().matchAll(/\.([\w-]+):focus-visible\{([^{}]*)\}/g))
        .filter(([, name]) => el.classList.contains(name))
        .map(([, , body]) => body)
        // Those in forced colours.
        .filter((body) => !body.includes('!important'));
      const what = el.getAttribute('aria-label') ?? el.textContent ?? '';
      expect(own.join(''), what).toContain(
        `outline:${FOCUS_RING_WIDTH}px solid ${rgbTheme.textColor};`
      );
      return [what, Number(own.join('').match(/.*outline-offset:(-?\d+)px/)?.[1])] as const;
    });
    const inside = offsets.filter(([, offset]) => offset === INSET_FOCUS_RING_OFFSET);
    expect(inside.map(([what]) => what).sort()).toEqual([
      'Drag to reorder track',
      'Move track down',
      'Move track up',
      'Remove track',
      'Track menu',
      'Volume',
    ]);
    for (const [what, offset] of offsets) {
      if (inside.some(([name]) => name === what)) continue;
      expect(offset, what).toBeGreaterThanOrEqual(TOGGLE_FOCUS_RING_OFFSET);
    }
  });

  it("a disabled track slider keeps core's track share", () => {
    renderControls();
    expect(css()).toMatch(
      new RegExp(`:disabled\\{opacity:${UNAVAILABLE_TRACK_BUTTON_SHARE / 100};`)
    );
  });

  it('a control faded at rest shows at full strength while it has keyboard focus', () => {
    renderControls();
    const focusRules = Array.from(css().matchAll(/([^{}]*:focus-visible[^{}]*)\{([^{}]*)\}/g))
      .map(([, , body]) => body)
      .filter((body) => /opacity/.test(body));
    // The track menu's button (the close button is a solid muted colour at
    // rest, #818).
    expect(focusRules.filter((body) => /opacity:\s*1\b/.test(body)).length).toBeGreaterThanOrEqual(
      1
    );
  });

  it("the track menu's border and divider are the theme's border colour", () => {
    renderControls();
    fireEvent.click(screen.getByRole('button', { name: 'Track menu' }));
    const borders = Array.from(css().matchAll(/border(-top)?:\s*1px solid ([^;}]+)/g)).map(
      (match) => match[2].trim()
    );
    // The dropdown's border and the divider between the two items.
    expect(
      borders.filter((colour) => colour === rgbTheme.borderColor).length
    ).toBeGreaterThanOrEqual(2);
    expect(css()).not.toMatch(/rgba\(128,\s*128,\s*128,\s*0\.[34]\)/);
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
