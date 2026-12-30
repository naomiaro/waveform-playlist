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
  const { fit, panelRef, buttonsRef, volumeRef, panRef, childrenRef } = useSlidersThatFit();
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
      <div ref={childrenRef} data-part="children">
        {withChildren && <button>FX</button>}
      </div>
    </div>
  );
}

const slider = (container: HTMLElement, name: string) =>
  container.querySelector<HTMLInputElement>(`[aria-label="${name}"]`);
const shown = (container: HTMLElement) =>
  [...container.querySelectorAll('input')]
    .map((input) => input.getAttribute('aria-label'))
    .join(' ');
/** Pointer 1 is the primary one, as the first finger or the mouse is. */
const press = (type: string, target: EventTarget, pointerId = 1) =>
  act(async () => {
    target.dispatchEvent(
      Object.assign(new Event(type, { bubbles: true }), { pointerId, isPrimary: pointerId === 1 })
    );
  });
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
    rerender(<Panel withChildren />);
    await resize({ panel: 98, buttons: 24, children: 48 });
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
    await act(async () => slider(container, 'volume')!.focus());
    await nextFrame();
    expect(shown(container)).toBe('volume');
    expect(document.activeElement).toBe(slider(container, 'volume'));
    await resize({ panel: 58, buttons: 24 });
    expect(shown(container)).toBe('volume');
    await act(async () => slider(container, 'volume')!.blur());
    await nextFrame();
    expect(shown(container)).toBe('');
  });

  it.each(['pointerup', 'pointercancel'])(
    'a pressed slider without the focus (WebKit) stays until the %s, anywhere on the page',
    async (end) => {
      heights = { panel: 98, buttons: 24 };
      const { container } = render(<Panel />);
      await press('pointerdown', slider(container, 'pan')!);
      await resize({ panel: 78, buttons: 24 });
      expect(shown(container)).toBe('volume pan');
      await press(end, document.body);
      await nextFrame();
      expect(shown(container)).toBe('volume');
      // The press over, it holds nothing in a row that shrinks later.
      await resize({ panel: 58, buttons: 24 });
      expect(shown(container)).toBe('');
    }
  );

  it('a release the page stops ends the hold', async () => {
    heights = { panel: 98, buttons: 24 };
    const { container } = render(<Panel />);
    const stop = (event: Event) => event.stopPropagation();
    for (const end of ['pointerup', 'pointercancel']) {
      document.body.addEventListener(end, stop, { once: true });
      await press('pointerdown', slider(container, 'pan')!);
      await resize({ panel: 78, buttons: 24 });
      expect(shown(container)).toBe('volume pan');
      await press(end, document.body);
      await nextFrame();
      expect(shown(container)).toBe('volume');
      await resize({ panel: 98, buttons: 24 });
    }
  });

  it('a press whose release never came holds nothing after the next one', async () => {
    heights = { panel: 98, buttons: 24 };
    const { container } = render(<Panel />);
    await press('pointerdown', slider(container, 'pan')!, 1);
    await press('pointerdown', slider(container, 'volume')!, 2);
    await resize({ panel: 58, buttons: 24 });
    expect(shown(container)).toBe('volume pan');
    // A finger gets a new id with each press, so neither id is released again.
    const buttons = container.querySelector('[data-part="buttons"]')!;
    const next = (type: string) =>
      act(async () => {
        buttons.dispatchEvent(
          Object.assign(new Event(type, { bubbles: true }), { pointerId: 3, isPrimary: true })
        );
      });
    await next('pointerdown');
    await next('pointerup');
    await nextFrame();
    expect(shown(container)).toBe('');
  });

  it('a second finger ends no hold of the first', async () => {
    heights = { panel: 98, buttons: 24 };
    const { container } = render(<Panel />);
    await press('pointerdown', slider(container, 'pan')!, 1);
    await press('pointerdown', container.querySelector('[data-part="buttons"]')!, 2);
    await resize({ panel: 78, buttons: 24 });
    await press('pointerup', document.body, 2);
    await nextFrame();
    expect(shown(container)).toBe('volume pan');
    await press('pointerup', document.body, 1);
    await nextFrame();
    expect(shown(container)).toBe('volume');
  });

  it('a press that takes the focus from a slider moves nothing until its click', async () => {
    heights = { panel: 98, buttons: 24 };
    const { container } = render(<Panel withChildren />);
    slider(container, 'pan')!.focus();
    await resize({ panel: 78, buttons: 24 });
    const button = container.querySelector('button')!;
    await press('pointerdown', button);
    await act(async () => button.focus());
    await nextFrame();
    expect(shown(container)).toBe('volume pan');
    await press('pointerup', button);
    expect(shown(container)).toBe('volume pan');
    await nextFrame();
    expect(shown(container)).toBe('volume');
  });

  it('a press elsewhere in the panel holds no slider', async () => {
    heights = { panel: 98, buttons: 24 };
    const { container } = render(<Panel />);
    await press('pointerdown', container.querySelector('[data-part="buttons"]')!);
    await resize({ panel: 78, buttons: 24 });
    expect(shown(container)).toBe('volume');
  });

  it('an unmounted panel leaves no observer and no listener behind', () => {
    heights = { panel: 98, buttons: 24 };
    const added = vi.spyOn(document, 'addEventListener');
    const { container, unmount } = render(
      <React.StrictMode>
        <Panel />
      </React.StrictMode>
    );
    const signals = added.mock.calls
      .filter(([type]) => type === 'pointerup' || type === 'pointercancel')
      .map(([, , options]) => (options as AddEventListenerOptions | undefined)?.signal);
    // Two effects under StrictMode, two listeners each: the first is cleaned up.
    expect(signals.map((signal) => signal?.aborted)).toEqual([true, true, false, false]);
    expect(observers.filter((o) => o.connected)).toHaveLength(1);
    expect(shown(container)).toBe('volume pan');
    unmount();
    expect(signals.every((signal) => signal?.aborted)).toBe(true);
    expect(observers.some((o) => o.connected)).toBe(false);
  });

  it('a panel that is not laid out keeps its sliders as they are', async () => {
    heights = { panel: 78, buttons: 24 };
    const { container } = render(<Panel />);
    await resize({ panel: 0, buttons: 0 });
    expect(shown(container)).toBe('volume');
  });
});
