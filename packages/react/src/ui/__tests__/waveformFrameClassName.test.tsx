// @vitest-environment jsdom
//
// `<Waveform className>` used to reach only a transient "Loading waveform..."
// placeholder; once the playlist rendered, the class was gone. It now goes on
// the playlist's outermost element.
import '../../__tests__/jsdom-polyfills'; // must be first
import { describe, it, expect, afterEach } from 'vitest';
import { render, cleanup } from '@testing-library/react';
import React from 'react';
import { ThemeProvider } from 'styled-components';
import { WaveformFrame } from '../components/WaveformFrame';
import { defaultTheme } from '../wfpl-theme';

afterEach(cleanup);

describe('WaveformFrame className', () => {
  it('puts className on the outermost element, next to the state attribute', () => {
    const { container } = render(
      <ThemeProvider theme={defaultTheme}>
        <WaveformFrame className="my-playlist" data-waveform-state="ready" />
      </ThemeProvider>
    );
    const root = container.firstElementChild as HTMLElement;
    expect(root.getAttribute('data-waveform-state')).toBe('ready');
    expect(root.classList.contains('my-playlist')).toBe(true);
  });
});
