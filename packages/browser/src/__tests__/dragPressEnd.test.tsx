// @vitest-environment jsdom
//
// The end of a dnd-kit drag (#1257): the main button's release while the right
// one is held, and the lift of a finger that held; and what moves an item that
// a finger holds (#1264). dnd-kit's real sensor.
import './jsdom-polyfills'; // must be first — sets globals the import graph needs
import React from 'react';
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { Feedback } from '@dnd-kit/dom';
import { DragDropProvider, useDraggable } from '@dnd-kit/react';
import { TOUCH_HOLD_DELAY } from '@waveform-playlist/core';
import { useDragSensors } from '../hooks/useDragSensors';

const onStart = vi.fn();
const onEnd = vi.fn();
const onMove = vi.fn();

const CLIP = { clipId: 'c', trackId: 't' };
const TRACK = { kind: 'track-reorder', trackId: 't' };
const Item = ({ data }: { data: Record<string, unknown> }) => {
  const { ref } = useDraggable({
    id: 'c',
    data,
    // The sensor alone: jsdom has no animations and no `matchMedia`.
    plugins: [Feedback.configure({ feedback: 'none' })],
  });
  return <div ref={ref} data-testid="item" />;
};
const Setup = ({ data = CLIP }: { data?: Record<string, unknown> }) => (
  <DragDropProvider
    sensors={useDragSensors({ touchOptimized: true })}
    onDragStart={onStart}
    onDragMove={(event) => onMove(event.to?.x, event.to?.y)}
    onDragEnd={(event) => onEnd(event.canceled)}
  >
    <Item data={data} />
  </DragDropProvider>
);

const send = (type: string, init: PointerEventInit) => {
  const event = new PointerEvent(type, {
    bubbles: true,
    cancelable: true,
    isPrimary: true,
    pointerId: 1,
    pointerType: 'mouse',
    clientY: 100,
    ...init,
  });
  return act(async () => {
    screen.getByTestId('item').dispatchEvent(event);
    await new Promise((resolve) => setTimeout(resolve, 30));
  });
};
/** A `touchend` at the item: whether the mouse press after it is prevented. */
const lift = async () => {
  const event = new Event('touchend', { bubbles: true, cancelable: true });
  await act(async () => void screen.getByTestId('item').dispatchEvent(event));
  return event.defaultPrevented;
};

beforeEach(() => {
  onStart.mockClear();
  onEnd.mockClear();
  onMove.mockClear();
  document.body.setPointerCapture ??= () => {};
  document.elementFromPoint ??= () => null;
});
afterEach(cleanup);

describe('the main button is released while the right one is held', () => {
  beforeEach(() => void render(<Setup />));

  it('ends the drag there; a later move or release is none, and the next drag is an ordinary one', async () => {
    await send('pointerdown', { button: 0, buttons: 1, clientX: 100 });
    await send('pointermove', { button: -1, buttons: 1, clientX: 140 });
    // The right button goes down: the drag goes on.
    await send('pointermove', { button: 2, buttons: 3, clientX: 140 });
    expect(onStart).toHaveBeenCalledTimes(1);
    expect(onEnd).not.toHaveBeenCalled();

    await send('pointermove', { button: 0, buttons: 2, clientX: 140 });
    expect(onEnd.mock.calls).toEqual([[false]]);
    await send('pointermove', { button: -1, buttons: 2, clientX: 200 });
    await send('pointerup', { button: 2, buttons: 0, clientX: 200 });
    expect(onEnd).toHaveBeenCalledTimes(1);

    await send('pointerdown', { button: 0, buttons: 1, clientX: 100 });
    await send('pointermove', { button: -1, buttons: 1, clientX: 140 });
    await send('pointerup', { button: 0, buttons: 0, clientX: 140 });
    expect(onStart).toHaveBeenCalledTimes(2);
    expect(onEnd.mock.calls).toEqual([[false], [false]]);
  });

  it('a press that has not moved yet is over too', async () => {
    await send('pointerdown', { button: 0, buttons: 1, clientX: 100 });
    await send('pointermove', { button: 2, buttons: 3, clientX: 100 });
    await send('pointermove', { button: 0, buttons: 2, clientX: 100 });
    await send('pointermove', { button: -1, buttons: 2, clientX: 160 });
    expect(onStart).not.toHaveBeenCalled();
  });
});

const touch = { pointerType: 'touch', clientX: 100 };
const hold = () =>
  act(() => new Promise<void>((resolve) => setTimeout(resolve, TOUCH_HOLD_DELAY + 50)));

describe('a finger that has held moves its item past the drag threshold (#1264)', () => {
  const at = (x: number, y = 0) => ({ pointerType: 'touch', clientX: 100 + x, clientY: 100 + y });

  it('a clip: along the timeline, from where it pressed, and from then on every pixel', async () => {
    render(<Setup />);
    await send('pointerdown', touch);
    await hold();
    expect(onStart).toHaveBeenCalledTimes(1);
    for (const [x, y] of [[1], [3], [-3], [0, 40]]) await send('pointermove', at(x, y));
    expect(onMove).not.toHaveBeenCalled();
    await send('pointermove', at(4));
    await send('pointermove', at(1));
    expect(onMove.mock.calls.map(([x]) => x)).toEqual([104, 101]);
    await send('pointerup', at(1));
    expect(onEnd.mock.calls).toEqual([[false]]);
  });

  it('a finger that drifted during the hold does not move it with the next pixel', async () => {
    render(<Setup />);
    await send('pointerdown', touch);
    await send('pointermove', at(4));
    await hold();
    for (const x of [5, 7, 1, -3]) await send('pointermove', at(x));
    expect(onMove).not.toHaveBeenCalled();
    await send('pointermove', at(8));
    expect(onMove.mock.calls.map(([x]) => x)).toEqual([108]);
  });

  it('a track: in any direction', async () => {
    render(<Setup data={TRACK} />);
    await send('pointerdown', touch);
    await hold();
    await send('pointermove', at(2, 2));
    expect(onMove).not.toHaveBeenCalled();
    await send('pointermove', at(0, 4));
    expect(onMove).toHaveBeenCalledTimes(1);
  });

  it('a mouse after it is not held back', async () => {
    render(<Setup />);
    await send('pointerdown', touch);
    await hold();
    await send('pointerup', touch);
    await send('pointerdown', { button: 0, buttons: 1, clientX: 100 });
    await send('pointermove', { button: -1, buttons: 1, clientX: 140 });
    await send('pointermove', { button: -1, buttons: 1, clientX: 102 });
    expect(onMove.mock.calls.map(([x]) => x)).toContain(102);
  });
});

describe("a finger's lift", () => {
  beforeEach(() => void render(<Setup />));

  it('after a hold gives no mouse press', async () => {
    await send('pointerdown', touch);
    await hold();
    expect(onStart).toHaveBeenCalledTimes(1);
    await send('pointerup', touch);
    expect(await lift()).toBe(true);
    // The next touch is a tap: its press and click are its own.
    await send('pointerdown', touch);
    await send('pointerup', touch);
    expect(await lift()).toBe(false);
  });

  it('after a tap keeps its press', async () => {
    await send('pointerdown', touch);
    await send('pointerup', touch);
    expect(await lift()).toBe(false);
  });
});
