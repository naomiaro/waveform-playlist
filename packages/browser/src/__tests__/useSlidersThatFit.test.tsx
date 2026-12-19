// @vitest-environment jsdom
// #1291: the default panel leaves out the sliders its track has no room for,
// by core's rule, the one `<daw-editor>`'s strip reads. jsdom lays nothing
// out, so the heights are given here; the drawn panel is measured in a
// browser: e2e/target-size.spec.ts.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import React from 'react';
import { useSlidersThatFit } from '../hooks/useSlidersThatFit';

interface Heights {
  /** Inside the border, which is 1 px at each side. */
  panel: number;
  /** How thick a browser zoomed out draws the 1 px border. */
  border?: number;
  buttons: number;
  children?: number;
}

let heights: Heights;
let observers: { callback: () => void; observed: Element[]; connected: boolean }[];

class ObserverStub {
  private entry: (typeof observers)[number];
  constructor(callback: () => void) {
    this.entry = { callback, observed: [], connected: true };
    observers.push(this.entry);
  }
  observe(element: Element) {
    this.entry.observed.push(element);
  }
  unobserve() {}
  disconnect() {
    this.entry.connected = false;
  }
}

const heightOf = (element: HTMLElement) => heights[element.dataset.part as keyof Heights] ?? 0;
const isPanel = (element: HTMLElement) => element.dataset.part === 'panel';

beforeEach(() => {
  observers = [];
  vi.stubGlobal('ResizeObserver', ObserverStub);
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (
    this: HTMLElement
  ) {
    const height = heightOf(this);
    return isPanel(this) && height > 0 ? height + 2 : height;
  });
  vi.spyOn(Element.prototype, 'clientHeight', 'get').mockImplementation(function (this: Element) {
    const element = this as HTMLElement;
    const height = heightOf(element);
    return isPanel(element) && height > 0 ? height + 2 - 2 * (heights.border ?? 1) : height;
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function Panel({ withChildren = false }: { withChildren?: boolean }) {
  const { fit, panelRef, buttonsRef, volumeRef, panRef, childrenRef } =
    useSlidersThatFit(withChildren);
  return (
    <div ref={panelRef} data-part="panel">
      <div ref={buttonsRef} data-part="buttons" />
      {fit.volume && (
        <div ref={volumeRef}>
          <input type="range" aria-label="volume" />
        </div>
      )}
      {fit.pan && (
        <div ref={panRef}>
          <input type="range" aria-label="pan" />
        </div>
      )}
      {withChildren && <div ref={childrenRef} data-part="children" />}
    </div>
  );
}

const slider = (container: HTMLElement, name: string) =>
  container.querySelector<HTMLInputElement>(`[aria-label="${name}"]`);
const shown = (container: HTMLElement) =>
  [...container.querySelectorAll('input')]
    .map((input) => input.getAttribute('aria-label'))
    .join(' ');
const nextFrame = () =>
  act(async () => {
    await new Promise((resolve) => requestAnimationFrame(resolve));
  });
const resize = (next: Heights) =>
  act(async () => {
    heights = next;
    observers.filter((o) => o.connected).forEach((o) => o.callback());
  });

describe('useSlidersThatFit', () => {
  it.each([
    [98, 'volume pan'],
    [96, 'volume pan'],
    [95, 'volume'],
    [72, 'volume'],
    [71, ''],
  ])('a panel of %i px inside its border shows "%s"', (panel, expected) => {
    heights = { panel, buttons: 24 };
    expect(shown(render(<Panel />).container)).toBe(expected);
  });

  it("buttons grown with the text size and the app's children take their height from the sliders", () => {
    heights = { panel: 98, buttons: 40 };
    expect(shown(render(<Panel />).container)).toBe('volume');
    cleanup();
    heights = { panel: 98, buttons: 24, children: 20 };
    expect(shown(render(<Panel withChildren />).container)).toBe('volume');
  });

  it('follows the panel, the buttons and the children as they change', async () => {
    heights = { panel: 98, buttons: 24 };
    const { container, rerender } = render(<Panel />);
    await resize({ panel: 78, buttons: 24 });
    expect(shown(container)).toBe('volume');
    await resize({ panel: 198, buttons: 24 });
    expect(shown(container)).toBe('volume pan');
    heights = { panel: 98, buttons: 24, children: 48 };
    rerender(<Panel withChildren />);
    expect(shown(container)).toBe('');
    const live = observers.filter((o) => o.connected);
    expect(live).toHaveLength(1);
    expect(live[0].observed.map((e) => (e as HTMLElement).dataset.part)).toEqual([
      'panel',
      'buttons',
      'children',
    ]);
  });

  it.each([
    [1.5, 'volume pan'],
    [2, 'volume pan'],
    // A border the app made thicker is not the zoom's.
    [4, 'volume'],
  ])('a 1 px border drawn %f px thick: "%s"', (border, expected) => {
    heights = { panel: 96, buttons: 24, border };
    expect(shown(render(<Panel />).container)).toBe(expected);
  });

  it('a slider that has the focus stays until the focus leaves it', async () => {
    heights = { panel: 98, buttons: 24 };
    const { container } = render(<Panel />);
    slider(container, 'pan')!.focus();
    await resize({ panel: 78, buttons: 24 });
    expect(shown(container)).toBe('volume pan');
    expect(document.activeElement).toBe(slider(container, 'pan'));
    // To the volume slider, which fits: it keeps the focus, and pan goes.
    slider(container, 'volume')!.focus();
    await nextFrame();
    expect(shown(container)).toBe('volume');
    expect(document.activeElement).toBe(slider(container, 'volume'));
    await resize({ panel: 58, buttons: 24 });
    expect(shown(container)).toBe('volume');
    slider(container, 'volume')!.blur();
    await nextFrame();
    expect(shown(container)).toBe('');
  });

  it('a panel that is not laid out keeps its sliders as they are', async () => {
    heights = { panel: 78, buttons: 24 };
    const { container } = render(<Panel />);
    await resize({ panel: 0, buttons: 0 });
    expect(shown(container)).toBe('volume');
  });
});
