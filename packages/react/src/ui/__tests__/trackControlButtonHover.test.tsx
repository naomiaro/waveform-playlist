// #726: an unavailable track control (`aria-disabled="true"`, TrackMuteButton
// during a take) keeps its colours under the pointer: every variant's hover
// rule leaves an aria-disabled button out.
import React from 'react';
import { render, cleanup } from '@testing-library/react';
import { describe, it, expect, afterEach } from 'vitest';
import { ThemeProvider } from 'styled-components';
import { Button } from '../components/TrackControls/Button';
import { defaultTheme } from '../wfpl-theme';

afterEach(() => {
  cleanup();
});

/** The selectors of every rule in the page's style elements that names :hover. */
function hoverSelectors(): string[] {
  const css = Array.from(document.querySelectorAll('style'))
    .map((style) => style.textContent ?? '')
    .join('\n');
  return Array.from(css.matchAll(/([^{}]*:hover[^{}]*)\{/g)).map((match) => match[1].trim());
}

describe('TrackControls Button hover', () => {
  it.each(['outline', 'danger', 'info'] as const)(
    'the %s variant does not change on hover while aria-disabled',
    (variant) => {
      render(
        <ThemeProvider theme={defaultTheme}>
          <Button $variant={variant} aria-disabled="true">
            Mute
          </Button>
        </ThemeProvider>
      );
      const selectors = hoverSelectors();
      expect(selectors.length).toBeGreaterThan(0);
      for (const selector of selectors) {
        expect(selector).toMatch(/:hover:not\(\[aria-disabled=['"]true['"]\]\)/);
      }
    }
  );
});
