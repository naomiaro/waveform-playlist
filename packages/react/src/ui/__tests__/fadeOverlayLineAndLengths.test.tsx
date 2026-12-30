// @vitest-environment jsdom
//
// #1267: a clip draws its fades at the lengths the players play them (core's
// clipFadeLengths: fades that together run longer than the clip are
// shortened, so the two overlays meet and do not overlap), and each fade has
// a 1 px line along its curve in the theme's fadeCurveColor, else its
// clipBoundaryColor.
import '../../__tests__/jsdom-polyfills'; // must be first
import React from 'react';
import { render, cleanup } from '@testing-library/react';
import { describe, it, expect, afterEach } from 'vitest';
import { ThemeProvider } from 'styled-components';
import { DragDropProvider } from '@dnd-kit/react';
import type { Fade } from '@waveform-playlist/core';
import { Clip } from '../components/Clip';
import { FadeOverlay } from '../components/FadeOverlay';
import { defaultTheme, darkTheme, type WaveformTheme } from '../wfpl-theme';
import { evenTime } from './helpers/evenTime';

afterEach(cleanup);

/** The left and width of each drawn fade's box, in px: 100 px a second. */
function fadeBoxes(seconds: number, fadeIn?: Fade, fadeOut?: Fade) {
  const { container } = render(
    <ThemeProvider theme={defaultTheme}>
      <DragDropProvider>
        <Clip
          clipId="c1"
          trackIndex={0}
          clipIndex={0}
          name="Clip"
          startSample={0}
          durationSamples={48000 * seconds}
          axis={evenTime(480)}
          fadeIn={fadeIn}
          fadeOut={fadeOut}
          showFades
        >
          <div />
        </Clip>
      </DragDropProvider>
    </ThemeProvider>
  );
  return Array.from(container.querySelectorAll('[data-fade-curve]')).map((path) => {
    const box = path.closest('svg')!.parentElement as HTMLElement;
    return { left: box.style.left, width: box.style.width };
  });
}

describe('a clip draws its fades at the lengths they play at', () => {
  it('fades that fit are drawn at their own lengths', () => {
    expect(fadeBoxes(4, { duration: 1 }, { duration: 1.5 })).toEqual([
      { left: '0px', width: '100px' },
      { left: '250px', width: '150px' },
    ]);
  });

  it('fades longer than the clip together are shortened in proportion and meet', () => {
    // 3 s + 1 s on a 2 s clip: 1.5 s and 0.5 s.
    expect(fadeBoxes(2, { duration: 3 }, { duration: 1 })).toEqual([
      { left: '0px', width: '150px' },
      { left: '150px', width: '50px' },
    ]);
  });

  it('one fade longer than the clip is drawn as long as the clip', () => {
    expect(fadeBoxes(2, undefined, { duration: 5 })).toEqual([{ left: '0px', width: '200px' }]);
  });
});

function lineColour(theme: Partial<WaveformTheme>): string | null {
  const { container } = render(
    <ThemeProvider theme={theme as WaveformTheme}>
      <FadeOverlay left={0} width={50} type="fadeIn" />
    </ThemeProvider>
  );
  return container.querySelector('[data-fade-curve]')!.getAttribute('stroke');
}

describe('the line along the fade curve', () => {
  it("is the theme's fadeCurveColor", () => {
    expect(lineColour({ ...darkTheme, fadeCurveColor: '#123456' })).toBe('#123456');
  });

  it("is the theme's clipBoundaryColor when fadeCurveColor is missing or empty", () => {
    expect(lineColour(darkTheme)).toBe(darkTheme.clipBoundaryColor);
    expect(lineColour({ ...darkTheme, fadeCurveColor: '' })).toBe(darkTheme.clipBoundaryColor);
  });

  it("is defaultTheme's clipBoundaryColor when the theme has neither", () => {
    const { clipBoundaryColor: _omitted, ...rest } = darkTheme;
    expect(lineColour(rest)).toBe(defaultTheme.clipBoundaryColor);
  });
});
