// A fade with no curve type is drawn with core's DEFAULT_FADE_TYPE, the curve
// every player and the export play for it (#489): one default, no drift.
import React from 'react';
import { render, cleanup } from '@testing-library/react';
import { describe, it, expect, afterEach } from 'vitest';
import { ThemeProvider } from 'styled-components';
import { DEFAULT_FADE_TYPE } from '@waveform-playlist/core';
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
