// #1264: what a finger drags after a hold (`touchOptimized`) lets the browser
// scroll until the hold is over; without the hold it drags at once, so the
// browser must not take the gesture. The same on `<daw-editor>`.
import '../../__tests__/jsdom-polyfills'; // must be first
import React from 'react';
import { render, cleanup } from '@testing-library/react';
import { describe, it, expect, afterEach } from 'vitest';
import { ThemeProvider } from 'styled-components';
import {
  CLIP_BOUNDARY_HANDLE_WIDTH,
  CLIP_BOUNDARY_TOUCH_HANDLE_WIDTH,
  TOUCH_HOLD_ACTION,
} from '@waveform-playlist/core';
import { ClipBoundary } from '../components/ClipBoundary';
import { ClipHeader } from '../components/ClipHeader';
import { ReorderRail } from '../components/TrackControls/ReorderRail';
import { defaultTheme } from '../wfpl-theme';

afterEach(cleanup);

/** The value the element's own class gives `property` (jsdom does not know `touch-action`). */
function declared(element: Element, property: string): string | undefined {
  const text = Array.from(document.querySelectorAll('style'), (s) => s.textContent ?? '').join('');
  for (const name of element.classList) {
    const body = text.match(new RegExp(`\\.${name}\\{([^}]*)\\}`))?.[1];
    const value = body?.match(new RegExp(`(?:^|;)${property}:([^;]*)`))?.[1];
    if (value !== undefined) return value;
  }
  return undefined;
}

function draw(ui: React.ReactElement, selector: string): Element {
  const { container } = render(<ThemeProvider theme={defaultTheme}>{ui}</ThemeProvider>);
  return container.querySelector(selector)!;
}

const PARTS: [string, (touchOptimized?: boolean) => Element][] = [
  [
    'a clip header',
    (touchOptimized) =>
      draw(
        <ClipHeader
          clipId="c"
          name="C"
          dragHandleProps={{ handleRef: () => {} }}
          touchOptimized={touchOptimized}
        />,
        '[data-clip-id]'
      ),
  ],
  [
    'a trim handle',
    (touchOptimized) =>
      draw(
        <ClipBoundary
          clipId="c"
          edge="left"
          dragHandleProps={{ ref: () => {} }}
          touchOptimized={touchOptimized}
        />,
        '[data-boundary-edge]'
      ),
  ],
  [
    'the reorder grip',
    (touchOptimized) =>
      draw(
        <ReorderRail
          onMoveUp={() => {}}
          onMoveDown={() => {}}
          gripLabel="Drag"
          touchOptimized={touchOptimized}
        />,
        '[aria-label="Drag"]'
      ),
  ],
];

describe.each(PARTS)('touch-action of %s', (_name, part) => {
  it('is none, and lets the browser scroll with touchOptimized', () => {
    expect(declared(part(), 'touch-action')).toBe('none');
    expect(declared(part(true), 'touch-action')).toBe(TOUCH_HOLD_ACTION);
  });
});

it("a clip header that does not drag is the page's to scroll from", () => {
  const header = draw(<ClipHeader clipId="c" name="C" disableDrag touchOptimized />, 'div');
  expect(declared(header, 'touch-action')).toBe('auto');
});

it("the trim handles have core's widths", () => {
  const handle = PARTS[1][1];
  expect(declared(handle(), 'width')).toBe(`${CLIP_BOUNDARY_HANDLE_WIDTH}px`);
  expect(declared(handle(true), 'width')).toBe(`${CLIP_BOUNDARY_TOUCH_HANDLE_WIDTH}px`);
});
