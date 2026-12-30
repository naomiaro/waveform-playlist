// @vitest-environment jsdom
//
// dnd-kit binds a draggable to the sensor options of the moment it mounts, and
// not again when the provider's `sensors` change: `useDragSensors` has to
// answer a press with its options of now (#1264).
import './jsdom-polyfills'; // must be first — sets globals the import graph needs
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { DragDropProvider, useDraggable } from '@dnd-kit/react';
import { useDragSensors } from '../hooks/useDragSensors';

const Item = () => {
  const { ref } = useDraggable({ id: 'c', data: { clipId: 'c', trackId: 't' } });
  return <div ref={ref} data-testid="item" />;
};

const Setup = ({ touch, onStart }: { touch: boolean; onStart: () => void }) => (
  <DragDropProvider
    sensors={useDragSensors({ touchOptimized: touch })}
    onBeforeDragStart={(event) => {
      onStart();
      event.preventDefault();
    }}
  >
    <Item />
  </DragDropProvider>
);

/** A finger's press on the mounted item, and a sideways move past the threshold at once. */
async function swipe() {
  const at = (type: string, clientX: number) =>
    new PointerEvent(type, {
      bubbles: true,
      cancelable: true,
      isPrimary: true,
      pointerId: 1,
      pointerType: 'touch',
      clientX,
      clientY: 100,
    });
  await act(async () => {
    fireEvent(screen.getByTestId('item'), at('pointerdown', 100));
    fireEvent(document, at('pointermove', 140));
    await Promise.resolve();
    fireEvent(document, at('pointerup', 140));
  });
}

describe('useDragSensors: options that change while the draggables are mounted', () => {
  afterEach(cleanup);

  it.each([
    ['switched on: a swipe no longer drags', true, 0],
    ['switched off: a swipe drags', false, 1],
  ])('touchOptimized %s', async (_name, touch, drags) => {
    const onStart = vi.fn();
    const { rerender } = render(<Setup touch={!touch} onStart={onStart} />);
    await swipe();
    expect(onStart).toHaveBeenCalledTimes(touch ? 1 : 0);
    onStart.mockClear();

    rerender(<Setup touch={touch} onStart={onStart} />);
    await swipe();
    expect(onStart).toHaveBeenCalledTimes(drags);
  });
});
