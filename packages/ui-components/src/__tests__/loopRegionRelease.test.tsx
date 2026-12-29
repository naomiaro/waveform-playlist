// A drag of the loop region ends where the mouse is let go, also when no
// `mousemove` told of that place; up to 3 px with no move it is a click.
import './jsdom-polyfills'; // must be first
import React, { useState } from 'react';
import { render, cleanup, fireEvent } from '@testing-library/react';
import { describe, it, expect, afterEach } from 'vitest';
import { TimescaleLoopRegion } from '../components/LoopRegion';

afterEach(cleanup);

/** The regions the app was told of, which it draws, as the browser package does. */
function mount(
  told: [number, number][],
  props: Partial<React.ComponentProps<typeof TimescaleLoopRegion>> = {}
) {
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
        {...props}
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
    fireEvent.mouseMove(document, { buttons: 1, clientX: 510 });
    fireEvent.mouseUp(document, { clientX: 530 });
    expect(told).toEqual([after(10), after(30)]);
    fireEvent.mouseMove(document, { buttons: 1, clientX: 560 });
    fireEvent.mouseUp(document, { clientX: 570 });
    expect(told).toHaveLength(2);
  });

  it('is told of once at the place of its last move, and can end where it began', () => {
    const told = press();
    fireEvent.mouseMove(document, { buttons: 1, clientX: 510 });
    fireEvent.mouseUp(document, { clientX: 510 });
    expect(told).toEqual([after(10)]);
    const back = (cleanup(), press());
    fireEvent.mouseMove(document, { buttons: 1, clientX: 510 });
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

  it('ends at a release 1 px past the last move', () => {
    const told = press();
    fireEvent.mouseMove(document, { buttons: 1, clientX: 510 });
    fireEvent.mouseUp(document, { clientX: 511 });
    expect(told).toEqual([after(10), after(11)]);
  });

  it('goes on when another button is released', () => {
    const told = press();
    fireEvent.mouseUp(document, { button: 2, buttons: 1, clientX: 530 });
    expect(told).toEqual([]);
    fireEvent.mouseUp(document, { clientX: 520 });
    expect(told).toEqual([after(20)]);
  });

  it.each<[string, () => void]>([
    ['the window loses the focus', () => fireEvent.blur(window)],
    ['the browser takes the pointer', () => window.dispatchEvent(new Event('pointercancel'))],
    ['the mouse moves with the button up', () => fireEvent.mouseMove(document, { clientX: 530 })],
    ['the component goes away', cleanup],
  ])('ends where it is when %s', (_case, lose) => {
    const told = press();
    fireEvent.mouseMove(document, { buttons: 1, clientX: 510 });
    lose();
    fireEvent.mouseMove(document, { buttons: 1, clientX: 540 });
    fireEvent.mouseUp(document, { clientX: 550 });
    expect(told).toEqual([after(10)]);
  });
});

describe('the drags of the loop region', () => {
  const handleOf = (container: HTMLElement, edge: string) =>
    container.querySelector(`[data-loop-marker-handle="${edge}"]`)!;

  it.each<[string, string, number, [number, number]]>([
    ['start', 'at the start of the timeline', -5000, [20, 200]],
    ['start', '10 px before the end marker', 5000, [190, 200]],
    ['end', '10 px after the start marker', -5000, [100, 110]],
    ['end', 'at the end of the timeline', 5000, [100, 900]],
  ])('the %s marker stops %s at the release', (edge, _where, clientX, region) => {
    const told: [number, number][] = [];
    const container = mount(told, { minPosition: 20, maxPosition: 900 });
    fireEvent.mouseDown(handleOf(container, edge), { button: 0, buttons: 1, clientX: 500 });
    fireEvent.mouseUp(document, { clientX });
    expect(told).toEqual([region]);
  });

  it('a new press ends a drag whose release was lost', () => {
    const told: [number, number][] = [];
    const container = mount(told);
    const press = { button: 0, buttons: 1, clientX: 500 };
    fireEvent.mouseDown(handleOf(container, 'start'), press);
    fireEvent.mouseDown(handleOf(container, 'start'), press);
    fireEvent.mouseUp(document, { clientX: 530 });
    expect(told).toEqual([[130, 200]]);
  });

  it('a marker looks held until the release, also when the app throws there', () => {
    const told: [number, number][] = [];
    const container = mount(told, {
      onLoopRegionChange: () => {
        throw new Error('the app');
      },
    });
    const idle = handleOf(container, 'start').className;
    fireEvent.mouseDown(handleOf(container, 'start'), { button: 0, buttons: 1, clientX: 500 });
    expect(handleOf(container, 'start').className).not.toBe(idle);
    const thrown: unknown[] = [];
    const onError = (event: ErrorEvent) => {
      event.preventDefault();
      thrown.push(event.error);
    };
    window.addEventListener('error', onError);
    fireEvent.mouseUp(document, { clientX: 530 });
    window.removeEventListener('error', onError);
    expect(thrown).toHaveLength(1);
    expect(handleOf(container, 'start').className).toBe(idle);
  });
});
