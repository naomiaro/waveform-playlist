// @vitest-environment jsdom
//
// While the pointer holds a trim handle or an annotation's edge, automatic scroll
// waits: from the press on, before anything drags, to the end of the drag. With
// dnd-kit's real sensor; the loop's half is in providerPlayback.test.ts, a page in
// e2e/held-edge-scroll.spec.ts.
import './jsdom-polyfills'; // must be first — sets globals the import graph needs
import React, { useEffect } from 'react';
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { AutoScroller, Feedback, type Draggable } from '@dnd-kit/dom';
import { DragDropProvider, useDragDropManager, useDraggable } from '@dnd-kit/react';
import { ScrollHoldContext, useScrollHoldOptional } from '../contexts/providerContexts';
import { MediaElementProvider } from '../MediaElementProvider';
import { useDragSensors } from '../hooks/useDragSensors';
import { createHold, type Hold } from '../providerInternals/hold';
import { holdScrollWhilePressed, isEdge, scrollAtBorderUnlessEdge } from '../utils/heldEdge';
import { TestProvider } from './helpers/arrangementProvider';

let hold: Hold;
/** Ends the drag as Escape or a zoom does. */
let cancel: () => void;
let manager: NonNullable<ReturnType<typeof useDragDropManager>>;
const autoScroller = () => manager.registry.plugins.get(AutoScroller)!;

const PLUGINS = [Feedback.configure({ feedback: 'none' })];
const Item = ({ id, data }: { id: string; data: Record<string, unknown> }) => {
  manager = useDragDropManager()!;
  useEffect(() => {
    cancel = () => void manager.actions.stop({ canceled: true });
  }, []);
  const { ref } = useDraggable({ id, data, plugins: PLUGINS });
  return <div ref={ref} data-testid={id} />;
};
const Setup = () => (
  <DragDropProvider sensors={useDragSensors()}>
    <Item id="clip" data={{ clipId: 'c', trackId: 't' }} />
    <Item id="trim" data={{ clipId: 'c', trackId: 't', boundary: 'right' }} />
    <Item id="annotation" data={{ annotationId: 'a', edge: 'end' }} />
  </DragDropProvider>
);

const fire = (type: string, id: string, x = 0, init: PointerEventInit = {}) =>
  act(async () => {
    screen.getByTestId(id).dispatchEvent(
      new PointerEvent(type, {
        bubbles: true,
        cancelable: true,
        isPrimary: true,
        pointerId: 1,
        pointerType: 'mouse',
        clientX: 100 + x,
        clientY: 100,
        button: 0,
        buttons: type === 'pointerup' ? 0 : 1,
        ...init,
      })
    );
    await new Promise((resolve) => setTimeout(resolve, 40));
  });

beforeEach(() => {
  document.body.setPointerCapture ??= () => {};
  document.elementFromPoint ??= () => null;
  window.matchMedia ??= (() => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  })) as unknown as typeof window.matchMedia;
  document.getAnimations ??= () => [];
  Element.prototype.getAnimations ??= () => [];
  globalThis.IntersectionObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof IntersectionObserver;
  hold = createHold();
  render(
    <ScrollHoldContext value={hold}>
      <Setup />
    </ScrollHoldContext>
  );
});
afterEach(cleanup);

describe.each(['trim', 'annotation'])('an edge under the pointer (%s)', (edge) => {
  it('is held from the press to its release, also when nothing was dragged', async () => {
    await fire('pointerdown', edge);
    expect(hold.active).toBe(true);
    await fire('pointerup', edge);
    expect(hold.active).toBe(false);
  });

  it('is held to the end of its drag', async () => {
    await fire('pointerdown', edge);
    await fire('pointermove', edge, 20);
    expect(hold.active).toBe(true);
    await fire('pointerup', edge, 20);
    expect(hold.active).toBe(false);
  });

  it('is let go by a cancelled drag, while the button is still down', async () => {
    await fire('pointerdown', edge);
    await fire('pointermove', edge, 20);
    await act(async () => cancel());
    expect(hold.active).toBe(false);
  });

  it('is let go when the browser takes the press for a scroll', async () => {
    await fire('pointerdown', edge);
    await fire('pointercancel', edge);
    expect(hold.active).toBe(false);
  });

  it('is let go by the next press when its release was never heard', async () => {
    await fire('pointerdown', edge);
    // A second finger is no next press.
    await fire('pointerdown', 'clip', 0, { isPrimary: false, pointerId: 2 });
    expect(hold.active).toBe(true);
    await fire('pointerdown', 'clip');
    expect(hold.active).toBe(false);
  });

  it('is not let go by another pointer', async () => {
    await fire('pointerdown', edge);
    await fire('pointerup', 'clip', 0, { pointerId: 2 });
    expect(hold.active).toBe(true);
    await fire('pointerup', edge);
  });

  it('is let go by a move with no button down, when its release was never heard', async () => {
    await fire('pointerdown', edge);
    await fire('pointermove', 'clip', 0, { buttons: 0, pointerId: 2 });
    expect(hold.active).toBe(true);
    await fire('pointermove', edge, 0, { buttons: 0 });
    expect(hold.active).toBe(false);
  });

  it('is let go when its window closes', async () => {
    await fire('pointerdown', edge);
    window.dispatchEvent(new Event('pagehide'));
    expect(hold.active).toBe(false);
  });

  it('leaves no listener behind', async () => {
    const signals: AbortSignal[] = [];
    const add = vi.spyOn(window, 'addEventListener').mockImplementation((_type, _on, options) => {
      const { signal } = (options ?? {}) as AddEventListenerOptions;
      if (signal) signals.push(signal);
    });
    const ended = vi.fn();
    const monitor = vi.spyOn(manager.monitor, 'addEventListener').mockReturnValue(ended);
    holdScrollWhilePressed(
      { target: screen.getByTestId(edge), pointerId: 1 } as unknown as PointerEvent,
      { manager } as unknown as Draggable,
      hold
    );
    const [type, letGo] = monitor.mock.calls[0];
    expect(type).toBe('dragend');
    (letGo as () => void)();
    add.mockRestore();
    monitor.mockRestore();
    expect(signals.length).toBeGreaterThan(0);
    expect(signals.every((signal) => signal.aborted)).toBe(true);
    expect(ended).toHaveBeenCalledOnce();
  });

  it('does not scroll the view at its border; a clip dragged afterwards does', async () => {
    expect(autoScroller().disabled).toBe(false);
    await fire('pointerdown', edge);
    await fire('pointermove', edge, 20);
    expect(autoScroller().disabled).toBe(true);
    await fire('pointerup', edge, 20);
    await fire('pointerdown', 'clip');
    expect(autoScroller().disabled).toBe(false);
    await fire('pointerup', 'clip');
    // The app's own choice from now on.
    autoScroller().disable();
    await fire('pointerdown', 'clip');
    expect(autoScroller().disabled).toBe(true);
    await fire('pointerup', 'clip');
  });

  it("leaves the border scrolling off where the app's drag setup switched it off", async () => {
    autoScroller().disable();
    await fire('pointerdown', edge);
    await fire('pointerup', edge);
    await fire('pointerdown', 'clip');
    expect(autoScroller().disabled).toBe(true);
    await fire('pointerup', 'clip');
  });
});

it("ends at the pointer's own release, without the sensor's last move", () => {
  const press = { target: screen.getByTestId('trim'), pointerId: 1 } as unknown as PointerEvent;
  holdScrollWhilePressed(press, { manager } as unknown as Draggable, hold);
  expect(hold.active).toBe(true);
  window.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1 }));
  expect(hold.active).toBe(false);
});

it('an edge in a drag setup without the plugin that scrolls at the border', () => {
  const source = {
    data: { boundary: 'left' },
    manager: { registry: { plugins: { get: () => undefined } } },
  } as unknown as Draggable;
  expect(() => scrollAtBorderUnlessEdge(source)).not.toThrow();
});

it('an edge in another document is held there', async () => {
  const frame = document.body.appendChild(document.createElement('iframe'));
  const inner = frame.contentDocument!.body.appendChild(
    frame.contentDocument!.createElement('div')
  );
  expect(inner instanceof Node).toBe(false);
  const press = { target: inner, pointerId: 1 } as unknown as PointerEvent;
  // jsdom takes a signal of the same window only; browsers take any.
  vi.stubGlobal('AbortController', (frame.contentWindow as typeof window).AbortController);
  holdScrollWhilePressed(press, { manager } as unknown as Draggable, hold);
  expect(hold.active).toBe(true);
  frame.contentWindow!.dispatchEvent(new Event('pagehide'));
  expect(hold.active).toBe(false);
  vi.unstubAllGlobals();
  frame.remove();
});

it.each([
  [{ boundary: 'left' }, true],
  [{ annotationId: 'a', edge: 'start' }, true],
  [{ annotationId: 'a' }, false],
  [{ edge: 'start' }, false],
  [{ clipId: 'c', boundary: undefined }, false],
  [undefined, false],
  [null, false],
])('%o is an edge: %s', (data, answer) => {
  expect(isEdge(data)).toBe(answer);
});

it('both providers give the hold, one for the life of the mount', () => {
  cleanup();
  const seen: (Hold | null)[] = [];
  const Reader = () => {
    seen.push(useScrollHoldOptional());
    return null;
  };
  const shown = render(
    <TestProvider>
      <Reader />
    </TestProvider>
  );
  shown.unmount();
  render(
    <MediaElementProvider
      track={{ source: 'a.mp3', waveformData: { sample_rate: 48000, duration: 1 } as never }}
    >
      <Reader />
    </MediaElementProvider>
  );
  expect(seen.every((given) => given !== null && !given.active)).toBe(true);
  expect(new Set(seen).size).toBe(2);
});

it('a clip that is dragged holds nothing: it stays under the pointer by itself', async () => {
  await fire('pointerdown', 'clip');
  await fire('pointermove', 'clip', 20);
  expect(hold.active).toBe(false);
  await fire('pointerup', 'clip', 20);
});
