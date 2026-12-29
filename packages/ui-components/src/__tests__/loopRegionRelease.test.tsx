// A drag of the loop region ends where the mouse is let go, also when no
// `mousemove` told of that place; up to 3 px with no move it is a click.
import './jsdom-polyfills'; // must be first
import React, { useState } from 'react';
import { render, cleanup, fireEvent } from '@testing-library/react';
import { describe, it, expect, afterEach } from 'vitest';
import { TimescaleLoopRegion } from '../components/LoopRegion';

afterEach(cleanup);

/** The regions the app was told of, which it draws, as the browser package does. */
function mount(told: [number, number][]) {
  const App = () => {
    const [[start, end], setRegion] = useState<[number, number]>([100, 200]);
    return (
      <TimescaleLoopRegion
        startPosition={start}
        endPosition={end}
        maxPosition={1000}
        onLoopRegionChange={(...region) => {
          told.push(region);
          setRegion(region);
        }}
      />
    );
  };
  return render(<App />).container;
}

const PARTS: [string, string, (x: number) => [number, number]][] = [
  ['the start marker', '[data-loop-marker-handle="start"]', (by) => [100 + by, 200]],
  ['the end marker', '[data-loop-marker-handle="end"]', (by) => [100, 200 + by]],
  ['the region', '[data-loop-region-timescale]', (by) => [100 + by, 200 + by]],
  ['the background', '[data-timescale-loop-creator]', (by) => [500, 500 + by]],
];

describe.each(PARTS)('a drag of %s', (name, selector, after) => {
  function press() {
    const told: [number, number][] = [];
    fireEvent.mouseDown(mount(told).querySelector(selector)!, {
      button: 0,
      buttons: 1,
      clientX: 500,
    });
    // A press on the background starts a region there.
    expect(told).toEqual(name === 'the background' ? [[500, 500]] : []);
    told.length = 0;
    return told;
  }

  it('ends at the release, past the last move', () => {
    const told = press();
    fireEvent.mouseMove(document, { clientX: 510 });
    fireEvent.mouseUp(document, { clientX: 530 });
    expect(told).toEqual([after(10), after(30)]);
    fireEvent.mouseMove(document, { clientX: 560 });
    fireEvent.mouseUp(document, { clientX: 570 });
    expect(told).toHaveLength(2);
  });

  it('is told of once at the place of its last move, and can end where it began', () => {
    const told = press();
    fireEvent.mouseMove(document, { clientX: 510 });
    fireEvent.mouseUp(document, { clientX: 510 });
    expect(told).toEqual([after(10)]);
    const back = (cleanup(), press());
    fireEvent.mouseMove(document, { clientX: 510 });
    fireEvent.mouseUp(document, { clientX: 500 });
    expect(back).toEqual([after(10), after(0)]);
  });

  it('is one with no move before the release from 4 px on', () => {
    const click = press();
    fireEvent.mouseUp(document, { clientX: 503 });
    expect(click).toEqual([]);
    const drag = (cleanup(), press());
    fireEvent.mouseUp(document, { clientX: 504 });
    expect(drag).toEqual([after(4)]);
  });
});
