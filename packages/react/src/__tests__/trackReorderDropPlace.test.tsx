// @vitest-environment jsdom
//
// Which place a track-reorder drag drops at, and the preview of it (#615):
// core's `trackDropIndex` over the rows as they are on each frame, with the real
// dnd-kit manager. dnd-kit's own collisions missed a drag made of one move, and
// did not look again after a scroll. The rows of the real column:
// trackReorderRows.test.tsx.
import './jsdom-polyfills'; // must be first
import React, { StrictMode, useRef } from 'react';
import { act, cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DragDropProvider } from '@dnd-kit/react';
import { DragDropManager } from '@dnd-kit/dom';
import { useTrackReorderHandle } from '../hooks/useTrackReorderHandle';
import {
  TrackContext,
  TrackSlotWiringContext,
  type TrackContextValue,
  type TrackSlotWiring,
} from '../components/trackContext';
import { reorderSources } from './helpers/reorderSources';

const IDS = ['a', 'b', 'c', 'd'];
/** Tops 0, 100, 400, 600; middles 50, 250, 500, 650. */
const HEIGHTS = [100, 300, 200, 100];
let scrolled = 0;
let isInPage = true;

const measureRows = () =>
  isInPage ? { top: -scrolled, scale: 1, ids: IDS, heights: HEIGHTS } : null;

/** What the drag has told the view to show: `a>1`, or `a>null` for its end. */
const previews: string[] = [];
/** What the end of the drag asks for: the index of the drop, or null. */
const ends: (number | null)[] = [];

const Grip: React.FC = () => {
  const { handleRef } = useTrackReorderHandle();
  return <button ref={handleRef}>grip</button>;
};

const Slot: React.FC<{ index: number }> = ({ index }) => {
  const elementRef = useRef<HTMLDivElement | null>(null);
  const wiring = useRef<TrackSlotWiring>({
    elementRef,
    setDragSource: () => {},
    measureRows,
    previewDrop: (trackId, toIndex) => void previews.push(`${trackId}>${toIndex}`),
    beginDrag: () => (toIndex) => void ends.push(toIndex),
  }).current;
  return (
    <div ref={elementRef} data-slot={IDS[index]}>
      <TrackSlotWiringContext value={wiring}>
        <TrackContext value={{ id: IDS[index], index } as TrackContextValue}>
          <Grip />
        </TrackContext>
      </TrackSlotWiringContext>
    </div>
  );
};

/** A press on the grip of track `id`, at `y`: dnd-kit is asked to start the drag. */
async function press(id: string, y: number, Mode: React.ElementType = React.Fragment) {
  const manager = new DragDropManager();
  const slots = (ids: readonly string[]) => (
    <Mode>
      <DragDropProvider manager={manager}>
        {ids.map((slot) => (
          <Slot key={slot} index={IDS.indexOf(slot)} />
        ))}
      </DragDropProvider>
    </Mode>
  );
  const view = render(slots(IDS));
  const source = reorderSources(manager, id)[0];
  await waitFor(() => expect(source.element).toBeTruthy());
  return {
    manager,
    /** Takes the slot of the track out, and leaves the provider. */
    removeSlot: () => act(() => view.rerender(slots(IDS.filter((slot) => slot !== id)))),
    /** Draws the slots in another order. */
    order: (ids: readonly string[]) => act(async () => view.rerender(slots(ids))),
    start: () => act(async () => manager.actions.start({ source, coordinates: { x: 10, y } })),
    moveTo: (to: number) => act(async () => manager.actions.move({ to: { x: 10, y: to } })),
    /** Moved and let go before the next frame. */
    dropAt: (to: number) =>
      act(async () => {
        manager.actions.move({ to: { x: 10, y: to } });
        await Promise.resolve();
        manager.actions.stop();
      }),
    stop: (canceled = false) => act(async () => manager.actions.stop({ canceled })),
  };
}

/** A drag of track `id`, pressed at `y`. */
async function drag(id: string, y: number, Mode?: React.ElementType) {
  const pressed = await press(id, y, Mode);
  await pressed.start();
  await waitFor(() => expect(pressed.manager.dragOperation.status.dragging).toBe(true));
  return pressed;
}

const settled = () => act(async () => new Promise((resolve) => setTimeout(resolve, 150)));
const shown = () => previews[previews.length - 1];

beforeEach(() => {
  scrolled = 0;
  isInPage = true;
  previews.length = 0;
  ends.length = 0;
  // What dnd-kit's drag asks for and jsdom lacks.
  window.matchMedia ??= (() => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  })) as unknown as typeof window.matchMedia;
  document.getAnimations ??= () => [];
  document.elementFromPoint ??= () => null;
  Element.prototype.getAnimations ??= () => [];
  globalThis.IntersectionObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof IntersectionObserver;
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('the place of a track-reorder drag (#615)', () => {
  it('one move past the middle of a taller row takes its place, and back again', async () => {
    const { moveTo, stop } = await drag('a', 50);
    await waitFor(() => expect(shown()).toBe('a>0'));
    await moveTo(280);
    await waitFor(() => expect(shown()).toBe('a>1'));
    await moveTo(520);
    await waitFor(() => expect(shown()).toBe('a>2'));
    await moveTo(60);
    await waitFor(() => expect(shown()).toBe('a>0'));
    await stop();
  });

  it('short of the middle it keeps its place', async () => {
    const { moveTo, stop } = await drag('a', 50);
    await moveTo(240);
    await settled();
    // Told once: the frames in which nothing changes set no state.
    expect(previews).toEqual(['a>0']);
    await stop();
  });

  it('a scroll with the pointer held still moves the place', async () => {
    const { moveTo, stop } = await drag('a', 50);
    await moveTo(110);
    await settled();
    expect(shown()).toBe('a>0');
    scrolled = 200;
    await waitFor(() => expect(shown()).toBe('a>1'));
    scrolled = 0;
    await waitFor(() => expect(shown()).toBe('a>0'));
    await stop();
  });

  it('rows with no box to measure keep the last place', async () => {
    const { moveTo, stop } = await drag('a', 50);
    await moveTo(280);
    await waitFor(() => expect(shown()).toBe('a>1'));
    isInPage = false;
    await moveTo(520);
    await settled();
    expect(shown()).toBe('a>1');
    await stop();
  });

  it.each([
    [650, 3],
    [499, 2],
    [10, 0],
  ])('released at %s with no frame in between, the drop is at %s', async (y, index) => {
    const { dropAt } = await drag('d', 650);
    await dropAt(y);
    expect(ends).toEqual([index]);
  });

  it('released with no box to measure, or cancelled, it drops nowhere', async () => {
    const first = await drag('d', 650);
    isInPage = false;
    await first.dropAt(10);
    expect(ends).toEqual([null]);
    cleanup();
    isInPage = true;
    const second = await drag('d', 650);
    await second.moveTo(10);
    await second.stop(true);
    expect(ends).toEqual([null, null]);
  });

  it('nothing is shown before dnd-kit has lifted the slot', async () => {
    const { manager, start, stop } = await press('a', 50);
    // dnd-kit lifts a slot after the render that follows the start.
    let draw = () => {};
    vi.spyOn(manager.renderer, 'rendering', 'get').mockReturnValue(
      new Promise<void>((resolve) => {
        draw = resolve;
      })
    );
    await start();
    await settled();
    expect(manager.dragOperation.status.dragging).toBe(false);
    expect(previews).toEqual([]);
    await act(async () => draw());
    await waitFor(() => expect(previews).toEqual(['a>0']));
    await stop();
  });

  it.each([
    { how: 'dropped', canceled: false },
    { how: 'cancelled', canceled: true },
  ])('$how: no preview comes after the end, which dnd-kit is slow to finish', async (end) => {
    const { manager, moveTo, stop } = await drag('a', 50);
    await moveTo(280);
    await waitFor(() => expect(shown()).toBe('a>1'));
    let draw = () => {};
    vi.spyOn(manager.renderer, 'rendering', 'get').mockReturnValue(
      new Promise<void>((resolve) => {
        draw = resolve;
      })
    );
    await stop(end.canceled);
    expect(manager.dragOperation.status.idle).toBe(false);
    previews.length = 0;
    scrolled = 300;
    await settled();
    expect(previews).toEqual([]);
    await act(async () => draw());
    await waitFor(() => expect(previews).toEqual(['a>null']));
  });

  it('a slot that is removed during its drag ends the preview and asks for no more frames', async () => {
    const { removeSlot } = await drag('a', 50);
    await waitFor(() => expect(shown()).toBe('a>0'));
    removeSlot();
    expect(shown()).toBe('a>null');
    const count = previews.length;
    const asked = vi.spyOn(window, 'requestAnimationFrame');
    scrolled = 300;
    await settled();
    expect(previews).toHaveLength(count);
    expect(asked).not.toHaveBeenCalled();
  });

  // The handle cancels its drag when it leaves the page, and StrictMode runs the
  // effects of a slot that React has moved again: gone and back, in one commit.
  it('goes on in StrictMode when React moves the slot', async () => {
    const { order, stop } = await drag('a', 50, StrictMode);
    await order(['b', 'a', 'c', 'd']);
    await order(['c', 'b', 'd', 'a']);
    expect(ends).toEqual([]);
    await stop();
    expect(ends).toEqual([0]);
  });
});
