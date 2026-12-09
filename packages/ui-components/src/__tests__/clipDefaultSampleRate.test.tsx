// A `Clip` given no `sampleRate` sizes its fade overlays at core's
// DEFAULT_SAMPLE_RATE (48000), as the rest of the view does without a rate.
import './jsdom-polyfills'; // must be first
import React from 'react';
import { render, cleanup } from '@testing-library/react';
import { describe, it, expect, afterEach } from 'vitest';
import { ThemeProvider } from 'styled-components';
import { DragDropProvider } from '@dnd-kit/react';
import { DEFAULT_SAMPLE_RATE } from '@waveform-playlist/core';
import { Clip } from '../components/Clip';
import { defaultTheme } from '../wfpl-theme';

afterEach(cleanup);

describe('Clip without a sampleRate', () => {
  it("sizes a one-second fade-in at core's default rate", () => {
    const { container } = render(
      <ThemeProvider theme={defaultTheme}>
        <DragDropProvider>
          <Clip
            clipId="c1"
            trackIndex={0}
            clipIndex={0}
            name="Clip"
            startSample={0}
            durationSamples={DEFAULT_SAMPLE_RATE * 4}
            samplesPerPixel={100}
            showFades
            fadeIn={{ duration: 1 }}
          />
        </DragDropProvider>
      </ThemeProvider>
    );
    const widths = Array.from(container.querySelectorAll<HTMLElement>('div')).map(
      (el) => el.style.width
    );
    expect(widths).toContain(`${DEFAULT_SAMPLE_RATE / 100}px`);
  });
});
