// @vitest-environment jsdom
//
// While the pointer holds a trim handle or an annotation's edge, automatic scroll
// waits: from the press on, before anything drags, to the end of the drag. With
// dnd-kit's real sensor; the loop's half is in providerPlayback.test.ts, a page in
// e2e/held-edge-scroll.spec.ts.
import './jsdom-polyfills'; // must be first — sets globals the import graph needs
import React, { useEffect } from 'react';
import { describe, it, expect, afterEach, beforeEach } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { Feedback } from '@dnd-kit/dom';
import { DragDropProvider, useDragDropManager, useDraggable } from '@dnd-kit/react';
import { ScrollHoldContext } from '../contexts/providerContexts';
import { useDragSensors } from '../hooks/useDragSensors';
import { createHold, type Hold } from '../providerInternals/hold';

let hold: Hold;
/** Ends the drag as Escape or a zoom does. */
let cancel: () => void;

const PLUGINS = [Feedback.configure({ feedback: 'none' })];
const Item = ({ id, data }: { id: string; data: Record<string, unknown> }) => {
  const manager = useDragDropManager();
  useEffect(() => {
    cancel = () => void manager?.actions.stop({ canceled: true });
  }, [manager]);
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
  window.matchMedia ??= (() => ({ matches: false })) as unknown as typeof window.matchMedia;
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
});

it('a clip that is dragged holds nothing: it stays under the pointer by itself', async () => {
  await fire('pointerdown', 'clip');
  await fire('pointermove', 'clip', 20);
  expect(hold.active).toBe(false);
  await fire('pointerup', 'clip', 20);
});
