// @vitest-environment jsdom
//
// Track's selected background: `selectedBackgroundColor` replaces
// theme.selectedTrackBackground on a selected track, and only there. The grid
// theme keys exist in both built-in themes.
import '../../__tests__/jsdom-polyfills'; // must be first
import React from 'react';
import { render, cleanup } from '@testing-library/react';
import { describe, it, expect, afterEach } from 'vitest';
import { ThemeProvider } from 'styled-components';
import { Track, type TrackProps } from '../components/Track';
import { defaultTheme, darkTheme } from '../wfpl-theme';

afterEach(cleanup);

function backgroundOf(props: Partial<TrackProps>): string {
  const { container } = render(
    <ThemeProvider theme={defaultTheme}>
      <Track numChannels={1} trackId="t1" backgroundColor="transparent" {...props} />
    </ThemeProvider>
  );
  const channel = container.querySelector('[data-track-id]') as HTMLElement;
  return getComputedStyle(channel).backgroundColor;
}

describe('Track selectedBackgroundColor', () => {
  it('replaces the theme colour on a selected track', () => {
    expect(backgroundOf({ isSelected: true, selectedBackgroundColor: 'rgba(1, 2, 3, 0.5)' })).toBe(
      'rgba(1, 2, 3, 0.5)'
    );
  });

  it('keeps the theme colour without the prop', () => {
    expect(backgroundOf({ isSelected: true })).toBe('rgb(232, 240, 254)');
  });

  it("an empty string is given as is, never the theme's opaque colour", () => {
    // '' falls through to theme.selectedTrackBackground with `||`.
    expect(['', 'rgba(0, 0, 0, 0)']).toContain(
      backgroundOf({ isSelected: true, selectedBackgroundColor: '' })
    );
  });

  it('is ignored on a track that is not selected', () => {
    expect(backgroundOf({ selectedBackgroundColor: 'rgba(1, 2, 3, 0.5)' })).toBe(
      'rgba(0, 0, 0, 0)'
    );
  });
});

describe('grid theme keys', () => {
  const keys = [
    'gridMajorLineColor',
    'gridMinorLineColor',
    'gridHighlightColor',
    'gridSelectedTrackBackground',
  ] as const;
  for (const [name, theme] of [
    ['defaultTheme', defaultTheme],
    ['darkTheme', darkTheme],
  ] as const) {
    it(`${name} defines all four`, () => {
      for (const key of keys) {
        expect(typeof theme[key]).toBe('string');
        expect(theme[key]).not.toBe('');
      }
    });
  }
});
