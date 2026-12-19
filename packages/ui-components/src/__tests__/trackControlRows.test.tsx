// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import React from 'react';
import { ThemeProvider } from 'styled-components';
import { DEFAULT_CLIP_HEADER_HEIGHT } from '@waveform-playlist/core';
import { ButtonGroup } from '../components/TrackControls/ButtonGroup';
import { ClipHeader, CLIP_HEADER_HEIGHT } from '../components/ClipHeader';
import { defaultTheme } from '../wfpl-theme';

afterEach(cleanup);

describe('ButtonGroup', () => {
  it("adds no line of its own, and gives an app's child its line height back", () => {
    // The row's height in a browser is in e2e/target-size.spec.ts.
    const { container } = render(
      <ThemeProvider theme={defaultTheme}>
        <ButtonGroup>
          <span>FX</span>
        </ButtonGroup>
      </ThemeProvider>
    );
    const group = container.firstElementChild!;
    expect(getComputedStyle(group).lineHeight).toBe('0');
    expect(getComputedStyle(group.firstElementChild!).lineHeight).toBe('1');
  });
});

describe('ClipHeader', () => {
  it.each([
    ['one that drags', { handleRef: () => {} }],
    ['one that does not', undefined],
  ])("%s is core's height, its line included on a page with no border-box rule", (_, handle) => {
    const { container } = render(
      <ThemeProvider theme={defaultTheme}>
        <ClipHeader clipId="c1" name="Kick" dragHandleProps={handle} />
      </ThemeProvider>
    );
    const style = getComputedStyle(container.firstElementChild!);
    expect(CLIP_HEADER_HEIGHT).toBe(DEFAULT_CLIP_HEADER_HEIGHT);
    expect(style.height).toBe(`${DEFAULT_CLIP_HEADER_HEIGHT}px`);
    expect(style.boxSizing).toBe('border-box');
  });
});
