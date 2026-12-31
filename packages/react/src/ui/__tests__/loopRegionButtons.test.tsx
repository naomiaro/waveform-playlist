// The loop region takes the main button alone, and its press on the background
// is marked taken (`preventDefault()`): the ruler below seeks on the others'.
import '../../__tests__/jsdom-polyfills'; // must be first
import React from 'react';
import { render, cleanup, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { TimescaleLoopRegion } from '../components/LoopRegion';

afterEach(cleanup);

describe.each([
  ['the background', '[data-timescale-loop-creator]'],
  ['the region', '[data-loop-region-timescale]'],
  ['a marker', '[data-loop-marker-handle="end"]'],
])('a press on %s of the loop region', (_name, selector) => {
  it.each([
    [0, 1, true],
    [1, 4, false],
    [2, 2, false],
    // The main button under a held right one.
    [0, 3, false],
  ])('with button %s of buttons %s changes the loop: %s', (button, buttons, changes) => {
    const onLoopRegionChange = vi.fn();
    const { container } = render(
      <TimescaleLoopRegion
        startPosition={100}
        endPosition={200}
        maxPosition={1000}
        onLoopRegionChange={onLoopRegionChange}
      />
    );
    const notPrevented = fireEvent.mouseDown(container.querySelector(selector)!, {
      button,
      buttons,
      clientX: 150,
    });
    fireEvent.mouseMove(document, { buttons: 1, clientX: 170 });
    fireEvent.mouseUp(document);
    expect(onLoopRegionChange.mock.calls.length > 0).toBe(changes);
    expect(notPrevented).toBe(!changes);
  });
});
