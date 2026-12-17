// @vitest-environment jsdom
//
// A clip's fade with no type is drawn with core's DEFAULT_FADE_TYPE, the
// curve every player plays for it (#489): the path both React providers draw
// through. A literal default on the drawing side fails this test.
import './jsdom-polyfills'; // must be first
import React from 'react';
import { render, cleanup } from '@testing-library/react';
import { describe, it, expect, afterEach } from 'vitest';
import { ThemeProvider } from 'styled-components';
import { DragDropProvider } from '@dnd-kit/react';
import { DEFAULT_FADE_TYPE, FADE_TYPES } from '@waveform-playlist/core';
import type { Fade, FadeType } from '@waveform-playlist/core';
import { Clip } from '../components/Clip';
import { defaultTheme } from '../wfpl-theme';

afterEach(cleanup);

function fadePaths(type: FadeType | undefined): string[] {
  const fade = (duration: number): Fade => (type === undefined ? { duration } : { duration, type });
  const { container, unmount } = render(
    <ThemeProvider theme={defaultTheme}>
      <DragDropProvider>
        <Clip
          clipId="c1"
          trackIndex={0}
          clipIndex={0}
          name="Clip"
          startSample={0}
          durationSamples={48000 * 4}
          sampleRate={48000}
          samplesPerPixel={480}
          fadeIn={fade(1)}
          fadeOut={fade(1.5)}
          showFades
        >
          <div />
        </Clip>
      </DragDropProvider>
    </ThemeProvider>
  );
  const paths = Array.from(container.querySelectorAll('[data-fade-curve]')).map(
    (p) => p.getAttribute('d') as string
  );
  unmount();
  return paths;
}

describe('a clip fade with no type', () => {
  it('draws both fades as DEFAULT_FADE_TYPE written out', () => {
    const untyped = fadePaths(undefined);
    expect(untyped).toHaveLength(2);
    expect(untyped).toEqual(fadePaths(DEFAULT_FADE_TYPE));
  });

  it('the comparison can fail: every other type draws other paths', () => {
    for (const type of FADE_TYPES) {
      if (type === DEFAULT_FADE_TYPE) continue;
      expect(fadePaths(type)).not.toEqual(fadePaths(DEFAULT_FADE_TYPE));
    }
  });
});
