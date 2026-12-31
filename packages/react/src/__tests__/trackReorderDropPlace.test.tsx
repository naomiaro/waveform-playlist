// @vitest-environment jsdom
//
// Which place a track-reorder drag drops at (#615): core's `trackDropIndex`
// over the rows as they are on each frame, with the real dnd-kit manager and
// its sorting plugin. dnd-kit's own collisions missed a drag made of one move,
// and did not look again after a scroll.
import './jsdom-polyfills'; // must be first
import React, { useRef } from 'react';
import { act, cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DragDropProvider } from '@dnd-kit/react';
import { isSortable } from '@dnd-kit/react/sortable';
import { DragDropManager } from '@dnd-kit/dom';
import { useTrackReorderHandle } from '../hooks/useTrackReorderHandle';
import type { TrackReorderData } from '../utils/clipDragData';
import {
  TrackContext,
  TrackSlotWiringContext,
  type TrackContextValue,
  type TrackSlotWiring,
} from '../components/trackContext';

const IDS = ['a', 'b', 'c', 'd'];
/** Tops 0, 100, 400, 600; middles 50, 250, 500, 650. */
const HEIGHTS = [100, 300, 200, 100];
let scrolled = 0;
let isInPage = true;

const measureRows = () => (isInPage ? { top: -scrolled, ids: IDS, heights: HEIGHTS } : null);

const Grip: React.FC = () => {
  const { handleRef } = useTrackReorderHandle();
  return <button ref={handleRef}>grip</button>;
};

const Slot: React.FC<{ index: number }> = ({ index }) => {
  const elementRef = useRef<HTMLDivElement | null>(null);
  const wiring = useRef<TrackSlotWiring>({
    elementRef,
    setDragSource: () => {},
    handleCount: { current: 0 },
    measureRows,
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

/** A drag of track `id`, pressed at `y`. */
async function drag(id: string, y: number) {
  const manager = new DragDropManager();
  render(
    <DragDropProvider manager={manager}>
      {IDS.map((slot, index) => (
        <Slot key={slot} index={index} />
      ))}
    </DragDropProvider>
  );
  const source = manager.registry.draggables.get(`track-reorder-${id}`)!;
  await waitFor(() => expect(source.element).toBeTruthy());
  await act(async () => {
    await manager.actions.start({ source, coordinates: { x: 10, y } });
  });
  await waitFor(() => expect(manager.dragOperation.status.dragging).toBe(true));
  return {
    moveTo: (to: number) => act(async () => manager.actions.move({ to: { x: 10, y: to } })),
    place: () => (isSortable(source) ? source.sortable.index : null),
    dropIndex: (source.data as TrackReorderData).dropIndex,
    stop: () => act(async () => manager.actions.stop({ canceled: true })),
  };
}

const settled = () => act(async () => new Promise((resolve) => setTimeout(resolve, 150)));

beforeEach(() => {
  scrolled = 0;
  isInPage = true;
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
afterEach(cleanup);

describe('the place of a track-reorder drag (#615)', () => {
  it('one move past the middle of a taller row takes its place, and back again', async () => {
    const { moveTo, place, stop } = await drag('a', 50);
    await moveTo(280);
    await waitFor(() => expect(place()).toBe(1));
    await moveTo(520);
    await waitFor(() => expect(place()).toBe(2));
    await moveTo(60);
    await waitFor(() => expect(place()).toBe(0));
    await stop();
  });

  it('short of the middle it keeps its place', async () => {
    const { moveTo, place, stop } = await drag('a', 50);
    await moveTo(240);
    await settled();
    expect(place()).toBe(0);
    await stop();
  });

  it('a scroll with the pointer held still moves the place', async () => {
    const { moveTo, place, stop } = await drag('a', 50);
    await moveTo(110);
    await settled();
    expect(place()).toBe(0);
    scrolled = 200;
    await waitFor(() => expect(place()).toBe(1));
    scrolled = 0;
    await waitFor(() => expect(place()).toBe(0));
    await stop();
  });

  it('the release can ask for the place with no frame in between', async () => {
    const { dropIndex, stop } = await drag('d', 650);
    expect(dropIndex(650)).toBe(3);
    expect(dropIndex(499)).toBe(2);
    expect(dropIndex(10)).toBe(0);
    isInPage = false;
    expect(dropIndex(10)).toBeNull();
    await stop();
  });
});
