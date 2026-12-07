// #1140: in forced colours the browser forces an element's background to the
// page colour, so the playhead line and the time selection disappeared. They
// opt out (`forced-color-adjust: none`) and take core's system colours: the
// playhead a solid line, the selection a see-through fill with solid edges.
import React from 'react';
import { render, cleanup } from '@testing-library/react';
import { describe, it, expect, afterEach } from 'vitest';
import { FORCED_SYSTEM_COLORS } from '@waveform-playlist/core';
import { Playhead, PlayheadWithMarker } from '../components/Playhead';
import { Selection } from '../components/Selection';
import { LoopRegionMarkers } from '../components/LoopRegion';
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
