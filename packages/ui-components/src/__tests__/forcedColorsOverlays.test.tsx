// #1140: in forced colours the browser forces an element's background to the
// page colour, so the playhead line and the time selection disappeared. They
// opt out (`forced-color-adjust: none`) and take core's system colours: the
// playhead a solid line, the selection a see-through fill with solid edges.
import React from 'react';
import { render, cleanup } from '@testing-library/react';
import { ThemeProvider } from 'styled-components';
import { describe, it, expect, afterEach } from 'vitest';
import { FORCED_SYSTEM_COLORS } from '@waveform-playlist/core';
import { Playhead, PlayheadWithMarker } from '../components/Playhead';
import { Selection } from '../components/Selection';
import { LoopRegionMarkers } from '../components/LoopRegion';
import { FadeOverlay } from '../components/FadeOverlay';
import { defaultTheme } from '../wfpl-theme';
import { forcedColorsRules } from './helpers/forcedColorsRules';

afterEach(cleanup);

const playheadProps = {
  position: 10,
  isPlaying: false,
  visualTimeRef: { current: 1 },
  samplesPerPixel: 100,
  sampleRate: 1000,
};

describe('forced colours: playhead and selection', () => {
  it('the playhead line opts out and takes the playhead colour', () => {
    const { container } = render(<Playhead {...playheadProps} />);
    expect(forcedColorsRules(container.firstElementChild!)).toEqual([
      `forced-color-adjust: none; background: ${FORCED_SYSTEM_COLORS.playhead};`,
    ]);
  });

  it("PlayheadWithMarker's line and marker take the playhead colour", () => {
    const { container } = render(<PlayheadWithMarker {...playheadProps} />);
    const [marker, line] = [...container.firstElementChild!.children];
    expect(forcedColorsRules(marker)).toEqual([
      `forced-color-adjust: none; border-top-color: ${FORCED_SYSTEM_COLORS.playhead};`,
    ]);
    expect(forcedColorsRules(line)).toEqual([
      `forced-color-adjust: none; background: ${FORCED_SYSTEM_COLORS.playhead};`,
    ]);
  });

  it('the selection is a see-through fill of the selection colour with solid edges', () => {
    const { container } = render(<Selection startPosition={10} endPosition={50} />);
    const colour = FORCED_SYSTEM_COLORS.selection;
    expect(forcedColorsRules(container.querySelector('[data-selection]')!)).toEqual([
      'forced-color-adjust: none; opacity: 1; box-sizing: border-box; ' +
        `background: color-mix(in srgb, ${colour} 30%, transparent); ` +
        `border-inline: 2px solid ${colour};`,
    ]);
  });

  // The loop region is told apart from the selection by its shape: dashed
  // edges where the selection's are solid.
  it('the loop region is a see-through fill with dashed edges and solid markers', () => {
    const { container } = render(<LoopRegionMarkers startPosition={10} endPosition={50} />);
    const colour = FORCED_SYSTEM_COLORS.loopRegion;
    const shade = container.querySelector('[data-loop-region-timescale]')!;
    expect(forcedColorsRules(shade)).toEqual([
      `forced-color-adjust: none; background: color-mix(in srgb, ${colour} 30%, transparent);`,
    ]);
    for (const edge of ['start', 'end']) {
      const handle = container.querySelector(`[data-loop-marker-handle="${edge}"]`)!;
      expect(forcedColorsRules(handle, '::before')).toEqual([
        'forced-color-adjust: none; opacity: 1; box-sizing: border-box; background: none; ' +
          `border-inline-start: 2px dashed ${colour};`,
      ]);
      expect(forcedColorsRules(handle, '::after')).toEqual([
        `forced-color-adjust: none; border-top-color: ${colour};`,
      ]);
    }
  });
});

// A fade is SVG: Chromium does not force a path's `fill`, so the fade kept
// its own colour. In forced colours a stylesheet rule (which wins over the
// `fill` attribute) draws a see-through fill and a solid line along the curve.
describe('forced colours: fades', () => {
  // FadeOverlay reads the theme, and styled-components' useTheme throws without a provider.
  const themed = (ui: React.ReactElement) => (
    <ThemeProvider theme={defaultTheme}>{ui}</ThemeProvider>
  );

  it('the faded part is a see-through fill of the fade colour', () => {
    const { container } = render(
      themed(<FadeOverlay left={0} width={50} type="fadeIn" color="#ff0000" />)
    );
    const area = container.querySelector('[data-fade-area]')!;
    expect(area.getAttribute('fill')).toBe('#ff0000');
    expect(forcedColorsRules(area)).toEqual([
      `forced-color-adjust: none; fill: ${FORCED_SYSTEM_COLORS.fade}; fill-opacity: 0.3;`,
    ]);
  });

  it('a solid 1 px line of the fade colour follows the curve, drawn only in forced colours', () => {
    const { container } = render(
      themed(<FadeOverlay left={0} width={50} type="fadeOut" curveType="sCurve" />)
    );
    const area = container.querySelector('[data-fade-area]')!;
    const curve = container.querySelector('[data-fade-curve]')!;
    // Outside forced colours the line has no stroke and no fill: nothing is
    // drawn. No attribute gives it one, and no rule outside the media query.
    expect(curve.getAttribute('fill')).toBe('none');
    expect(curve.getAttribute('stroke')).toBeNull();
    expect(getComputedStyle(curve).stroke).toBe('');
    expect(forcedColorsRules(curve)).toEqual([
      `forced-color-adjust: none; stroke: ${FORCED_SYSTEM_COLORS.fade}; ` +
        'stroke-width: 1px; vector-effect: non-scaling-stroke;',
    ]);
    // The curve's points are the area's edge, without the corners that close it.
    const points = curve.getAttribute('d')!.replace(/^M /, '');
    expect(points.split(' L ').length).toBeGreaterThan(10);
    expect(area.getAttribute('d')).toContain(` L ${points} L `);
  });
});
