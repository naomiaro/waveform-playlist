// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import React from 'react';
import { ThemeProvider } from 'styled-components';
import { ButtonGroup } from '../components/TrackControls/ButtonGroup';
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
