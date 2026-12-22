// The loop region takes the main button only, and its press on the background
// is marked taken (`preventDefault()`): the ruler below seeks on the others'.
import './jsdom-polyfills'; // must be first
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
    [0, true],
    [1, false],
    [2, false],
  ])('with button %s changes the loop: %s', (button, changes) => {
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
      clientX: 150,
    });
    fireEvent.mouseMove(document, { clientX: 170 });
    fireEvent.mouseUp(document);
    expect(onLoopRegionChange.mock.calls.length > 0).toBe(changes);
    expect(notPrevented).toBe(!changes);
  });
});
