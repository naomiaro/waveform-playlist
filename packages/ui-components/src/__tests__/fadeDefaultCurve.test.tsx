// A fade with no curve type is drawn with core's DEFAULT_FADE_TYPE, the curve
// every player and the export play for it (#489): one default, no drift.
import React from 'react';
import { render, cleanup } from '@testing-library/react';
import { describe, it, expect, afterEach } from 'vitest';
import { ThemeProvider } from 'styled-components';
import { DEFAULT_FADE_TYPE, FADE_TYPES, fadeGainAt } from '@waveform-playlist/core';
import type { FadeType } from '@waveform-playlist/core';
import { FadeOverlay } from '../components/FadeOverlay';
import { defaultTheme } from '../wfpl-theme';

afterEach(cleanup);

function pathOf(curveType?: FadeType): string {
  const { container, unmount } = render(
    <ThemeProvider theme={defaultTheme}>
      <FadeOverlay left={0} width={80} type="fadeIn" curveType={curveType} />
    </ThemeProvider>
  );
  const d = (container.querySelector('path') as SVGPathElement).getAttribute('d') as string;
  unmount();
  return d;
}

describe('a fade drawn with no curve type', () => {
  it('is the default curve: the same path as DEFAULT_FADE_TYPE written out', () => {
    expect(pathOf()).toBe(pathOf(DEFAULT_FADE_TYPE));
  });

  it('a value that is not a curve type is drawn as the default curve too', () => {
    expect(pathOf('bogus' as FadeType)).toBe(pathOf(DEFAULT_FADE_TYPE));
  });

  it('the comparison can fail: every other curve type draws another path', () => {
    for (const type of ['linear', 'exponential', 'sCurve', 'logarithmic'] as const) {
      if (type === DEFAULT_FADE_TYPE) continue;
      expect(pathOf(type)).not.toBe(pathOf(DEFAULT_FADE_TYPE));
    }
  });
});

describe('the drawn curve is the played curve (core fadeGainAt), every type, both sides', () => {
  function curvePoints(
    curveType: FadeType,
    side: 'fadeIn' | 'fadeOut',
    width: number,
    gain?: number
  ) {
    const { container, unmount } = render(
      <ThemeProvider theme={defaultTheme}>
        <FadeOverlay left={0} width={width} type={side} curveType={curveType} gain={gain} />
      </ThemeProvider>
    );
    const d = (container.querySelector('[data-fade-curve]') as SVGPathElement).getAttribute('d');
    unmount();
    return (d as string)
      .replace(/^M /, '')
      .split(' L ')
      .map((p) => p.split(',').map(Number) as [number, number]);
  }

  it.each(FADE_TYPES.flatMap((type) => [[type, 'fadeIn'] as const, [type, 'fadeOut'] as const]))(
    '%s %s',
    (type, side) => {
      const width = 80;
      const points = curvePoints(type, side, width);
      expect(points.length).toBe(81);
      for (const [x, y] of points) {
        // A fade-out is drawn mirrored: the point at x shows the fade at width - x.
        const fraction = side === 'fadeIn' ? x / width : 1 - x / width;
        const gain = fadeGainAt(type, fraction, side === 'fadeIn');
        // The path is rounded to two decimals of a 100-unit height.
        expect(Math.abs(y - (1 - gain) * 100)).toBeLessThanOrEqual(0.005 + 1e-9);
      }
    }
  );

  // An exponential fade ramps from an absolute floor whatever the clip's
  // gain, so its shape, drawn as a fraction of the gain, depends on it.
  it.each([
    [0.5, 'fadeIn'],
    [2, 'fadeIn'],
    [0.5, 'fadeOut'],
    [0.0005, 'fadeIn'],
  ] as const)('exponential at clip gain %s, %s', (clipGain, side) => {
    const width = 80;
    const points = curvePoints('exponential', side, width, clipGain);
    for (const [x, y] of points) {
      const fraction = side === 'fadeIn' ? x / width : 1 - x / width;
      const gain = fadeGainAt('exponential', fraction, side === 'fadeIn', clipGain);
      expect(Math.abs(y - (1 - gain) * 100)).toBeLessThanOrEqual(0.005 + 1e-9);
    }
    // The comparison can fail: at gain 1 the path is another one.
    expect(points).not.toEqual(curvePoints('exponential', side, width));
  });
});
