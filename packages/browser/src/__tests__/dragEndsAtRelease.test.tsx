// @vitest-environment jsdom
//
// A drag ends where the pointer is let go: a release is one last move and then the
// end, where dnd-kit drops the move that waits for the next frame and never reads
// the release's position. dnd-kit's real sensor.
import './jsdom-polyfills'; // must be first — sets globals the import graph needs
import React, { useEffect } from 'react';
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { Feedback, PointerSensor } from '@dnd-kit/dom';
import { DragDropProvider, useDragDropManager, useDraggable } from '@dnd-kit/react';
import { DRAG_THRESHOLD, TOUCH_HOLD_DELAY } from '@waveform-playlist/core';
import { useDragSensors } from '../hooks/useDragSensors';

/** What the handlers are told, in order. */
const log: string[] = [];
const onClick = vi.fn();
let preventMoves = false;

/** Ends the drag as a zoom or another change does. */
let stop: () => void;

const Item = () => {
  const manager = useDragDropManager();
  useEffect(() => {
    stop = () => void manager?.actions.stop({ canceled: true });
  }, [manager]);
  const { ref } = useDraggable({
    id: 'c',
    data: { clipId: 'c', trackId: 't' },
    plugins: [Feedback.configure({ feedback: 'none' })],
  });
  return <div ref={ref} data-testid="item" onClick={onClick} />;
};
const Setup = ({ plain = false }: { plain?: boolean }) => {
  const sensors = useDragSensors({ touchOptimized: true });
  return (
    <DragDropProvider
      sensors={plain ? [PointerSensor] : sensors}
      onDragStart={() => void log.push('start')}
      onDragMove={(event) => {
        log.push(`move ${event.to?.x}`);
        if (preventMoves) event.preventDefault();
      }}
      onDragEnd={({ canceled, operation }) =>
        void log.push(`${canceled ? 'cancel' : 'end'} ${operation.position.current.x - 100}`)
      }
    >
      <Item />
    </DragDropProvider>
  );
};

const at = (x: number, init: PointerEventInit = {}): PointerEventInit => ({
  bubbles: true,
  cancelable: true,
  isPrimary: true,
  pointerId: 1,
  pointerType: 'mouse',
  clientX: 100 + x,
  clientY: 100,
  button: 0,
  buttons: 1,
  ...init,
});
const fire = (type: string, x: number, init?: PointerEventInit) =>
  screen.getByTestId('item').dispatchEvent(new PointerEvent(type, at(x, init)));
const wait = (ms = 40) => act(() => new Promise<void>((resolve) => setTimeout(resolve, ms)));
/** A drag in progress, `x` px from its press, with no move that waits. */
const dragTo = async (x: number, init?: PointerEventInit) => {
  await act(async () => void fire('pointerdown', 0, init));
  await act(async () => void fire('pointermove', x, init));
  await wait();
  log.length = 0;
};
const touch = { pointerType: 'touch' };

beforeEach(() => {
  log.length = 0;
  preventMoves = false;
  onClick.mockClear();
  document.body.setPointerCapture ??= () => {};
  document.elementFromPoint ??= () => null;
});
afterEach(cleanup);

describe('the release of a drag', () => {
  beforeEach(() => void render(<Setup />));

  it('hands over the move that waits for a frame, before the end', async () => {
    await dragTo(20);
    act(() => {
      fire('pointermove', 60);
      fire('pointerup', 60, { buttons: 0 });
    });
    expect(log).toEqual(['move 160', 'end 60']);
    // The frame it waited for moves nothing any more.
    await wait();
    expect(log).toHaveLength(2);
  });

  it('counts its own position, with no move there', async () => {
    await dragTo(20);
    act(() => void fire('pointerup', 60, { buttons: 0 }));
    expect(log).toEqual(['move 160', 'end 60']);
  });

  it('where the last move was moves nothing again', async () => {
    await dragTo(20);
    act(() => void fire('pointerup', 20, { buttons: 0 }));
    expect(log).toEqual(['end 20']);
  });

  it('of the main button counts while another is held', async () => {
    await dragTo(20);
    act(() => void fire('pointermove', 60, { button: 0, buttons: 2 }));
    expect(log).toEqual(['move 160', 'end 60']);
  });

  it('of another pointer ends nothing', async () => {
    await dragTo(20);
    act(() => void fire('pointerup', 60, { pointerId: 2 }));
    expect(log).toEqual([]);
  });

  it('is followed by an ordinary drag', async () => {
    await dragTo(20);
    act(() => void fire('pointerup', 60, { buttons: 0 }));
    await wait();
    await dragTo(30);
    act(() => void fire('pointerup', 31, { buttons: 0 }));
    expect(log).toEqual(['move 131', 'end 31']);
  });

  it('leaves the drag where it was when a handler prevents the last move', async () => {
    await dragTo(20);
    preventMoves = true;
    act(() => void fire('pointerup', 60, { buttons: 0 }));
    expect(log).toEqual(['move 160', 'end 20']);
  });
});

describe('a release before the drag has begun', () => {
  beforeEach(() => void render(<Setup />));

  it('waits for the start that is under way, then moves and ends', async () => {
    act(() => {
      fire('pointerdown', 0);
      fire('pointermove', 20);
      fire('pointerup', 60, { buttons: 0 });
    });
    await wait();
    expect(log[0]).toBe('start');
    expect(log.slice(-2)).toEqual(['move 160', 'end 60']);
  });

  it('is a drag when it is past the threshold, and a click up to it', async () => {
    act(() => {
      fire('pointerdown', 0);
      fire('pointerup', DRAG_THRESHOLD, { buttons: 0 });
    });
    await wait();
    expect(log).toEqual([]);
    act(() => {
      fire('pointerdown', 0);
      fire('pointerup', DRAG_THRESHOLD + 1, { buttons: 0 });
    });
    await wait();
    expect(log[0]).toBe('start');
    expect(log[log.length - 1]).toBe(`end ${DRAG_THRESHOLD + 1}`);
  });

  it('is cancelled by an Escape while it waits', async () => {
    act(() => {
      fire('pointerdown', 0);
      fire('pointermove', 20);
      fire('pointerup', 60, { buttons: 0 });
      screen
        .getByTestId('item')
        .dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    await wait();
    expect(log.filter((entry) => entry.startsWith('end'))).toEqual([]);
    expect(log.filter((entry) => entry.startsWith('move'))).toEqual([]);
  });
});

describe('an end that is no release takes no position', () => {
  beforeEach(() => void render(<Setup />));

  it.each([
    ['pointercancel', () => fire('pointercancel', 60)],
    ['a stop by the page', () => stop()],
    [
      'Escape',
      () =>
        screen
          .getByTestId('item')
          .dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })),
    ],
  ])('%s', async (_name, end) => {
    await dragTo(20);
    act(() => {
      fire('pointermove', 40);
      end();
    });
    expect(log).toEqual(['cancel 20']);
    act(() => void fire('pointerup', 60, { buttons: 0 }));
    await wait();
    expect(log).toEqual(['cancel 20']);
  });

  it('a stop by the page, and the release before React has drawn it', async () => {
    await dragTo(20);
    act(() => {
      stop();
      fire('pointerup', 60, { buttons: 0 });
    });
    await wait();
    expect(log).toEqual(['cancel 20']);
  });
});

describe('a finger that held', () => {
  beforeEach(() => void render(<Setup />));

  it.each([
    [DRAG_THRESHOLD, ['end 0']],
    [DRAG_THRESHOLD + 1, [`move ${101 + DRAG_THRESHOLD}`, `end ${DRAG_THRESHOLD + 1}`]],
  ])('lifted %s px on: past the threshold only', async (x, expected) => {
    await act(async () => void fire('pointerdown', 0, touch));
    await wait(TOUCH_HOLD_DELAY + 50);
    expect(log).toEqual(['start']);
    log.length = 0;
    act(() => void fire('pointerup', x, touch));
    expect(log).toEqual(expected);
  });

  it('too short drags nothing, wherever it is lifted', async () => {
    act(() => {
      fire('pointerdown', 0, touch);
      fire('pointerup', 60, touch);
    });
    await wait(TOUCH_HOLD_DELAY + 50);
    expect(log).toEqual([]);
  });
});

// When this fails after an upgrade, dnd-kit does it itself, and `HoldPointerSensor`'s part may go.
it("dnd-kit's own sensor loses both", async () => {
  render(<Setup plain />);
  await dragTo(20);
  act(() => {
    fire('pointermove', 60);
    fire('pointerup', 60, { buttons: 0 });
  });
  expect(log).toEqual(['end 20']);
});
