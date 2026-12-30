/**
 * #818: a clip's trim handles are drawn as React's `ClipBoundary` draws them
 * (both editors match): under the pointer a line of
 * `--daw-clip-boundary-color` on the clip's edge at core's line width, and
 * while dragged the same line at core's drag width, with nothing drawn
 * beside it; core's `clipBoundary` system colour in forced colours; above
 * the clip header. The default line is 3:1 against the clip's colours on its
 * inner side with the default properties; its outer side (the row, the grid,
 * the next clip) is not held to 3:1.
 */
import { describe, it, expect } from 'vitest';
import {
  CLIP_BOUNDARY_DRAG_LINE_WIDTH,
  CLIP_BOUNDARY_LINE_WIDTH,
  FORCED_SYSTEM_COLORS,
} from '@waveform-playlist/core';
import { CANVAS_THEME_DEFAULTS, clipStyles, THEME_DEFAULTS } from '../styles/theme';

const css = clipStyles.cssText.replace(/\s+/g, ' ');
const LINE = `var(--daw-clip-boundary-color, ${THEME_DEFAULTS['--daw-clip-boundary-color']})`;

/** The body of the first rule whose selector is exactly `selector`, outside `@media`. */
function rule(selector: string, text = css): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return text.match(new RegExp(`(?:^|[}\\s])${escaped} \\{([^}]*)\\}`))?.[1].trim() ?? '';
}

describe('<daw-editor> trim handle colours', () => {
  it.each(['left', 'right'] as const)(
    "the %s handle under the pointer: only the line, at core's line width",
    (edge) => {
      const body = rule(`.clip-boundary[data-boundary-edge='${edge}']:hover`);
      expect(body).toBe(`border-${edge}: ${CLIP_BOUNDARY_LINE_WIDTH}px solid ${LINE};`);
    }
  );

  it.each(['left', 'right'] as const)(
    "the %s handle while dragged: only the line, at core's drag width, after the hover rule",
    (edge) => {
      const selector = `.clip-boundary[data-boundary-edge='${edge}'].dragging`;
      expect(rule(selector)).toBe(
        `border-${edge}: ${CLIP_BOUNDARY_DRAG_LINE_WIDTH}px solid ${LINE};`
      );
      // Same specificity as :hover: the later rule wins under the pointer.
      expect(css.indexOf(selector)).toBeGreaterThan(
        css.indexOf(`.clip-boundary[data-boundary-edge='${edge}']:hover`)
      );
    }
  );

  it('draws no band: no rule of the handle, in any state or in forced colours, sets a background', () => {
    const handleRules = Array.from(
      clipStyles.cssText.matchAll(/([^{}]*\.clip-boundary[^{}]*)\{([^}]*)\}/g),
      (m) => ({ selector: m[1].trim(), body: m[2] })
    );
    // the base, :hover and .dragging of both edges, and the forced-colours copies
    expect(handleRules.length).toBeGreaterThanOrEqual(10);
    for (const { selector, body } of handleRules) expect(body, selector).not.toMatch(/background/);
  });

  it.each(['left', 'right'] as const)(
    'the %s handle pressed, before a drag starts: the hover line (the timeline captures the pointer, so :hover is lost)',
    (edge) => {
      const selector = `.clip-boundary[data-boundary-edge='${edge}'].pressed`;
      expect(rule(selector)).toBe(`border-${edge}: ${CLIP_BOUNDARY_LINE_WIDTH}px solid ${LINE};`);
      // .dragging comes later, so a drag (still pressed) draws the wider line.
      expect(css.indexOf(`.clip-boundary[data-boundary-edge='${edge}'].dragging`)).toBeGreaterThan(
        css.indexOf(selector)
      );
    }
  );

  it('widens the line only in the drag state (.dragging, past the drag threshold), not on a press', () => {
    expect(clipStyles.cssText).not.toMatch(/\.clip-boundary[^{}]*:active/);
  });

  it('keeps its box when the line widens: the border is inside the 8 px', () => {
    expect(rule('.clip-boundary')).toContain('box-sizing: border-box');
  });

  it("in forced colours, core's clipBoundary system colour", () => {
    const media = css.slice(css.indexOf('@media (forced-colors: active)'));
    expect(media.length).toBeGreaterThan(0);
    const colour = FORCED_SYSTEM_COLORS.clipBoundary;
    expect(rule('.clip-boundary', media)).toContain('forced-color-adjust: none');
    expect(rule(`.clip-boundary[data-boundary-edge='left']:hover`, media)).toContain(
      `border-left: ${CLIP_BOUNDARY_LINE_WIDTH}px solid ${colour}`
    );
    expect(rule(`.clip-boundary[data-boundary-edge='left'].dragging`, media)).toContain(
      `border-left: ${CLIP_BOUNDARY_DRAG_LINE_WIDTH}px solid ${colour}`
    );
  });

  it('is drawn above the clip header', () => {
    const z = (selector: string) => Number(rule(selector).match(/z-index: (\d+)/)?.[1]);
    expect(z('.clip-boundary')).toBeGreaterThan(z('.clip-header'));
  });
});

function channels(hex: string): number[] {
  const digits = hex.slice(1);
  expect(digits).toMatch(/^[0-9a-f]{6}$/i);
  return [0, 2, 4].map((at) => parseInt(digits.slice(at, at + 2), 16));
}
function luminance(rgb: number[]): number {
  const [r, g, b] = rgb.map((value) => {
    const c = value / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a: number[], b: number[]): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}
/** `top` at `alpha` drawn over the opaque `under`. */
const over = (top: number[], alpha: number, under: number[]) =>
  top.map((value, at) => Math.round(value * alpha + under[at] * (1 - alpha)));

describe('the default trim handle line', () => {
  const line = channels(THEME_DEFAULTS['--daw-clip-boundary-color']);
  const track = channels(THEME_DEFAULTS['--daw-track-background']);
  const editor = channels(THEME_DEFAULTS['--daw-background']);
  const green = [99, 199, 95];
  // What a clip draws on the line's inner side; the outer side borders the
  // row, the grid or the next clip and is not held to 3:1.
  const under: Array<[string, number[]]> = [
    ['the waveform bars', channels(THEME_DEFAULTS['--daw-wave-color'])],
    ['the track background', track],
    // A selected row is a see-through green over the editor's background;
    // over the grid, a clip is the track background with a green inset.
    ['a selected row', over(green, 0.08, editor)],
    ['a selected clip over the grid', over(green, 0.06, track)],
    ['the clip header', over([0, 0, 0], 0.4, track)],
    ['the piano roll background', channels(THEME_DEFAULTS['--daw-piano-roll-background'])],
    ['a note', channels(CANVAS_THEME_DEFAULTS['--daw-piano-roll-note-color'])],
    [
      'the piano roll background on a selected track',
      channels(THEME_DEFAULTS['--daw-piano-roll-selected-background']),
    ],
  ];
  it.each(under)('is 3:1 against %s', (_name, colour) => {
    expect(contrast(line, colour)).toBeGreaterThanOrEqual(3);
  });

  it('leaves the bars and the notes 3:1 against their backgrounds', () => {
    expect(contrast(channels(THEME_DEFAULTS['--daw-wave-color']), track)).toBeGreaterThanOrEqual(3);
    const note = channels(CANVAS_THEME_DEFAULTS['--daw-piano-roll-note-color']);
    for (const roll of [
      THEME_DEFAULTS['--daw-piano-roll-background'],
      THEME_DEFAULTS['--daw-piano-roll-selected-background'],
    ]) {
      expect(contrast(note, channels(roll)), roll).toBeGreaterThanOrEqual(3);
    }
  });
});

// #1116: the tint of a selected track is under 3:1 against an unselected one,
// so the mark shows the selection. Its inner side borders the selected track;
// its outer side, the track above or below, is not held to 3:1.
describe('the default mark of the selected track', () => {
  const mark = channels(
    THEME_DEFAULTS['--daw-selected-track-indicator-color'].match(/#[0-9a-f]{6}/)![0]
  );
  const track = channels(THEME_DEFAULTS['--daw-track-background']);
  const editor = channels(THEME_DEFAULTS['--daw-background']);
  const green = [99, 199, 95];
  const beside: Array<[string, number[]]> = [
    ['the controls', channels(THEME_DEFAULTS['--daw-controls-background'])],
    ['the selected row', over(green, 0.08, editor)],
    // With the grid the row's tint is over a stripe (`--daw-grid-highlight`).
    ['the selected row on a grid stripe', over(green, 0.08, over([255, 255, 255], 0.02, editor))],
    ['a clip', track],
    ['a clip over the grid', over(green, 0.06, track)],
    ['the waveform bars', channels(THEME_DEFAULTS['--daw-wave-color'])],
    ['the clip header', over([0, 0, 0], 0.4, track)],
    ['a MIDI clip', channels(THEME_DEFAULTS['--daw-piano-roll-selected-background'])],
    ['a note', channels(CANVAS_THEME_DEFAULTS['--daw-piano-roll-note-color'])],
  ];
  it.each(beside)('is 3:1 against %s', (_name, colour) => {
    expect(contrast(mark, colour)).toBeGreaterThanOrEqual(3);
  });

  it('follows the trim handle colour of the page', () => {
    expect(THEME_DEFAULTS['--daw-selected-track-indicator-color']).toMatch(
      /^var\(--daw-clip-boundary-color, #[0-9a-f]{6}\)$/
    );
  });
});

describe('the default track sliders', () => {
  const controls = channels(THEME_DEFAULTS['--daw-controls-background']);
  // The track is a see-through white over the controls background.
  const [r, g, b, a] = THEME_DEFAULTS['--daw-controls-slider-track'].match(/[\d.]+/g)!.map(Number);
  const track = over([r, g, b], a, controls);
  const thumb = channels(THEME_DEFAULTS['--daw-controls-text']);

  it('has a track 3:1 against the controls background (its extent)', () => {
    expect(contrast(track, controls)).toBeGreaterThanOrEqual(3);
  });

  it('has a thumb 3:1 against the track and the controls background (its value)', () => {
    expect(contrast(thumb, track)).toBeGreaterThanOrEqual(3);
    expect(contrast(thumb, controls)).toBeGreaterThanOrEqual(3);
  });
});

// #1267: a clip's fade drawings (`fades`) are drawn as React's FadeOverlay:
// a see-through fill above the curve and a 1 px line along it, the line in
// the trim handle's colour by default, core's `fade` system colour in forced
// colours; under the header and the trim handles.
describe('<daw-editor> fade drawing colours', () => {
  const FILL = `var(--daw-fade-overlay-color, ${THEME_DEFAULTS['--daw-fade-overlay-color']})`;
  const CURVE = `var(--daw-fade-curve-color, ${THEME_DEFAULTS['--daw-fade-curve-color']})`;

  it('the line falls back to the trim handle colour, the fill to a see-through red-orange', () => {
    expect(THEME_DEFAULTS['--daw-fade-curve-color']).toBe(LINE);
    expect(THEME_DEFAULTS['--daw-fade-overlay-color']).toBe('rgba(200, 100, 80, 0.5)');
  });

  it('draws the fill and a 1 px line that does not scale with the stretched box', () => {
    expect(rule('.clip-fade .fade-area')).toBe(`fill: ${FILL}; stroke: none;`);
    expect(rule('.clip-fade .fade-curve')).toBe(
      `fill: none; stroke: ${CURVE}; stroke-width: 1px; vector-effect: non-scaling-stroke;`
    );
  });

  it('takes no pointer events and sets no z-index: under the header and the trim handles', () => {
    expect(rule('.clip-fade')).toContain('pointer-events: none');
    expect(rule('.clip-fade')).not.toMatch(/z-index/);
  });

  it("in forced colours, core's fade system colour: a see-through fill and a solid line", () => {
    const media = css.slice(css.lastIndexOf('@media (forced-colors: active)'));
    const colour = FORCED_SYSTEM_COLORS.fade;
    expect(rule('.clip-fade', media)).toBe('forced-color-adjust: none;');
    expect(rule('.clip-fade .fade-area', media)).toBe(`fill: ${colour}; fill-opacity: 0.3;`);
    expect(rule('.clip-fade .fade-curve', media)).toBe(`stroke: ${colour};`);
  });
});

describe('the default fade curve line', () => {
  // The line shows the curve against what the clip draws below it, where it
  // is not faded; above it is the see-through fill (as the trim handle's
  // outer side, not held to 3:1).
  // The line's own default, with a `var()` fallback resolved through the
  // table, as the browser reads it when the page sets neither property.
  const resolve = (value: string): string => {
    const reference = value.match(/^var\((--[\w-]+),\s*(.+)\)$/);
    if (!reference) return value;
    const [, name, fallback] = reference;
    const named = (THEME_DEFAULTS as Record<string, string | undefined>)[name];
    return resolve(named ?? fallback);
  };
  const line = channels(resolve(THEME_DEFAULTS['--daw-fade-curve-color']));

  it('resolves a var() fallback through the table, else to its own fallback', () => {
    expect(resolve('var(--daw-clip-boundary-color, #123456)')).toBe(
      THEME_DEFAULTS['--daw-clip-boundary-color']
    );
    expect(resolve('var(--daw-no-such-colour, #123456)')).toBe('#123456');
  });
  const track = channels(THEME_DEFAULTS['--daw-track-background']);
  const editor = channels(THEME_DEFAULTS['--daw-background']);
  const green = [99, 199, 95];
  const below: Array<[string, number[]]> = [
    ['the waveform bars', channels(THEME_DEFAULTS['--daw-wave-color'])],
    ['the track background', track],
    ['a selected row', over(green, 0.08, editor)],
    ['a selected clip over the grid', over(green, 0.06, track)],
    ['the piano roll background', channels(THEME_DEFAULTS['--daw-piano-roll-background'])],
    ['a note', channels(CANVAS_THEME_DEFAULTS['--daw-piano-roll-note-color'])],
    [
      'the piano roll background on a selected track',
      channels(THEME_DEFAULTS['--daw-piano-roll-selected-background']),
    ],
  ];
  it.each(below)('is 3:1 against %s', (_name, colour) => {
    expect(contrast(line, colour)).toBeGreaterThanOrEqual(3);
  });
});
