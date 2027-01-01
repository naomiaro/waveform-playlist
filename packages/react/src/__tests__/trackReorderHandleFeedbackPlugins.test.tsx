// @vitest-environment jsdom
//
// @dnd-kit 0.5 moved the `feedback` mode of an item into per-entity plugin
// config. useTrackReorderHandle MUST keep `feedback: 'move'` (see its comment:
// the default splices React-owned DOM, 'none' does not move the slot), and must
// not be a dnd-kit sortable, whose plugin moves the slots in the DOM (#615).
// (The hook was the component SortableTrackControls until #687.)
import './jsdom-polyfills'; // must be first
import React, { useRef } from 'react';
import { render, cleanup, waitFor } from '@testing-library/react';
import { describe, it, expect, afterEach } from 'vitest';
import { DragDropProvider } from '@dnd-kit/react';
import { DragDropManager, Feedback } from '@dnd-kit/dom';
import { OptimisticSortingPlugin } from '@dnd-kit/dom/sortable';
import { useTrackReorderHandle } from '../hooks/useTrackReorderHandle';
import {
  TrackContext,
  TrackSlotWiringContext,
  type TrackContextValue,
} from '../components/trackContext';
import { reorderSources } from './helpers/reorderSources';

afterEach(() => {
  cleanup();
});

const TRACK = { id: 't1', index: 0 } as TrackContextValue;
const dragSource: boolean[] = [];

const Grip: React.FC = () => {
  const { handleRef } = useTrackReorderHandle();
  return <button ref={handleRef as React.Ref<HTMLButtonElement>}>grip</button>;
};

const Slot: React.FC = () => {
  const elementRef = useRef<HTMLDivElement | null>(null);
  const wiring = useRef({
    elementRef,
    setDragSource: (value: boolean) => void dragSource.push(value),
    measureRows: () => null,
    previewDrop: () => {},
    beginDrag: () => () => {},
  }).current;
  return (
    <div ref={elementRef} data-slot="">
      <TrackSlotWiringContext value={wiring}>
        <TrackContext value={TRACK}>
          <Grip />
        </TrackContext>
      </TrackSlotWiringContext>
    </div>
  );
};

function mountHandle() {
  const manager = new DragDropManager();
  render(
    <DragDropProvider manager={manager}>
      <Slot />
    </DragDropProvider>
  );
  return manager;
}

describe('useTrackReorderHandle per-entity Feedback plugin config (@dnd-kit 0.5)', () => {
  it('registers the slot with feedback: "move"', () => {
    const manager = mountHandle();
    const source = reorderSources(manager, 't1')[0];
    expect(source).toBeDefined();
    expect(source!.pluginConfig(Feedback)?.feedback).toBe('move');
    // No drop animation (#796): with 'move' it had no placeholder to fly
    // to and held the slot at the pointer for ~250 ms.
    expect(source!.pluginConfig(Feedback)?.dropAnimation).toBeNull();
  });

  it('is not a sortable: no plugin that moves the slots, and no drop target', () => {
    const manager = mountHandle();
    expect(manager.registry.plugins.get(OptimisticSortingPlugin)).toBeUndefined();
    expect([...manager.registry.droppables]).toEqual([]);
  });

  it("the item that is dragged is the slot's element, and the grip is its handle", async () => {
    const manager = mountHandle();
    const source = reorderSources(manager, 't1')[0];
    // Handed to dnd-kit once the provider is known to hold the manager (#1112).
    await waitFor(() => {
      expect(source.element).toBe(document.querySelector('[data-slot]'));
      expect(source.handle).toBe(document.querySelector('button'));
    });
    expect(source.data).toMatchObject({ kind: 'track-reorder', trackId: 't1' });
  });

  // The slot can have another handle, which is the one that is held.
  it('says nothing to the slot while it is not the one that is held', () => {
    dragSource.length = 0;
    mountHandle();
    cleanup();
    expect(dragSource).toEqual([]);
  });
});
