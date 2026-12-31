import { use, useCallback, useEffect } from 'react';
import { isSortable, useSortable } from '@dnd-kit/react/sortable';
import { RestrictToVerticalAxis } from '@dnd-kit/abstract/modifiers';
import { Feedback } from '@dnd-kit/dom';
import type { DragDropManager } from '@dnd-kit/dom';
import type { Plugins } from '@dnd-kit/abstract';
import { holdFocus, trackDropIndex } from '@waveform-playlist/core';
import type { TrackId } from '@waveform-playlist/core';
import type { TrackReorderData } from '../utils/clipDragData';
import { createDragPopoverHealer } from '../utils/dragPopoverHealer';
import { warnOnce } from '../components/partWarnings';
import { useProviderGatedDragRefs } from '../ui/index';
import { TrackSlotWiringContext, useTrack } from '../components/trackContext';
import type { TrackSlotWiring } from '../components/trackContext';

export interface TrackReorderHandle {
  /** Attach to the element the track is dragged by (a grip). */
  handleRef: (element: Element | null) => void;
  /** True while this track is the one being dragged. */
  isDragSource: boolean;
}

// `dropAnimation: null`: with 'move' there is no placeholder to fly to, so
// dnd-kit's default drop animation animated the lifted slot from where it was
// to where it was, and the slot hung at the pointer for ~250 ms before
// jumping into place (measured on #796, on dev and on the branch alike).
const MOVE_FEEDBACK = Feedback.configure({ feedback: 'move', dropAnimation: null });

const GROUP = 'playlist-tracks';

/**
 * No collisions of dnd-kit's: they are looked for only when the pointer moves,
 * so a scroll kept the old place, and a drag made of one move had none (#615).
 */
const noCollision = () => null;

/** Core's rule for the drop place, as in `<daw-editor>`. */
function dropIndexOf(
  trackId: TrackId,
  pointerY: number,
  wiring: TrackSlotWiring | null
): number | null {
  const rows = wiring?.measureRows();
  const from = rows ? rows.ids.indexOf(trackId) : -1;
  return rows && from !== -1 ? trackDropIndex(rows.heights, from, pointerY - rows.top) : null;
}

/** Makes the slot that has the index now the target, which moves the dragged one there. */
function dropOnIndex(manager: DragDropManager, index: number): void {
  for (const droppable of manager.registry.droppables) {
    if (!isSortable(droppable)) continue;
    if (droppable.sortable.group === GROUP && droppable.sortable.index === index) {
      void manager.actions.setDropTarget(droppable.id);
      return;
    }
  }
}

const withMoveFeedback = (defaults: Plugins): Plugins => [...defaults, MOVE_FEEDBACK];

/**
 * Makes the track whose control panel the caller is part of a vertical
 * sortable item in the ambient `DragDropProvider` (`ClipInteractionProvider`),
 * dragged by the element `handleRef` is attached to (#687; it replaces
 * `SortableTrackControls`). `<TrackReorderGrip />` is this hook with the
 * built-in grip; call it yourself for a grip of your own. Once per panel: two
 * calls for one track register the same sortable id twice.
 *
 * The item that moves is the slot `<WaveformTrackControls>` draws around the
 * panel (the keyed element React reorders, #796), not an element of the
 * caller. The per-source modifiers REPLACE the
 * provider's clip modifiers for this operation, so track drags are
 * vertical-only and skip clip collision and snap. Data kind 'track-reorder'
 * is the discriminator the shared drag handlers branch on.
 */
export function useTrackReorderHandle(): TrackReorderHandle {
  const { id, index } = useTrack();
  const wiring = use(TrackSlotWiringContext);
  const dropIndex = useCallback(
    (pointerY: number) => dropIndexOf(id, pointerY, wiring),
    [id, wiring]
  );
  const data: TrackReorderData = { kind: 'track-reorder', trackId: id, dropIndex };
  const sortable = useSortable({
    id: `track-reorder-${id}`,
    index,
    group: GROUP,
    type: 'track',
    accept: ['track'],
    data,
    modifiers: [RestrictToVerticalAxis],
    collisionDetector: noCollision,
    // Per-entity Feedback config (@dnd-kit 0.5+ moved `feedback` out of the
    // hook options into `plugins`). The FUNCTION form extends the sortable's
    // default plugins — a bare array would silently drop
    // OptimisticSortingPlugin, which drives the live `sortable.index` that
    // the preview reads (covered by trackReorderHandleFeedbackPlugins.test).
    //
    // feedback: 'move' disables the Feedback plugin's placeholder/clone
    // splicing for this sortable. That plugin does raw, React-bypassing DOM
    // surgery on ANY pointer movement during an activated drag
    // (insertAdjacentElement to splice in a placeholder, then
    // `placeholder.replaceWith(element)` on drop) — confirmed via
    // MutationObserver instrumentation to relocate the React-owned row 6
    // times during a single one-slot drag, leaving its final parent/sibling
    // different from what React's fiber tree still believes. (Measured when
    // the registered element was one level inside the keyed slot, before
    // #796; not re-run with the slot itself.) The placeholder splice is created only when
    // `feedback !== 'move'` (@dnd-kit/dom Feedback.ts) — 'move' keeps the
    // dragged element in the live DOM (no clone/placeholder) and moves it with
    // the pointer. Not `feedback: 'none'`, as the boundary trims have (Clip.tsx,
    // AnnotationBox.tsx): the plugin then moves nothing, and the slot would
    // stay where it is. OptimisticSortingPlugin still moves the element during the
    // drag (`insertAdjacentElement` next to the item it is dragged over);
    // that is safe only because the element is the keyed slot (#796, below).
    // See notes/track-controls-and-reorder.md "Track Reordering".
    plugins: withMoveFeedback,
  });
  const { isDragSource, sortable: item } = sortable;
  // The slot and the grip reach dnd-kit only under a DragDropProvider: with
  // none (a panel with no ClipInteractionProvider, where the grip's buttons
  // still move the track), they would register with dnd-kit's default
  // manager and get its keyboard instructions and `aria-pressed` (#1112).
  const gate = useProviderGatedDragRefs();
  const ref = gate(sortable.ref);
  const handleRef = gate(sortable.handleRef);

  // The sortable item is the slot's element, which the part owns: the keyed
  // `ControlSlot`, so that the sorting plugin's moves are moves of the nodes
  // React reorders. An element inside it was moved into the neighbouring
  // slot, and React's next reorder left it there (#796). It is handed to
  // dnd-kit here, after the commit that mounted it. Not in a layout
  // effect: a child's layout effects run before React attaches its parent's
  // ref, so the slot's element would still be null on the first mount (tried:
  // no drag started at all).
  useEffect(() => {
    if (!wiring) return undefined;
    ref(wiring.elementRef.current);
    return () => ref(null);
  }, [ref, wiring]);

  // One handle per panel: a second one registers the same sortable id again.
  useEffect(() => {
    if (!wiring) return undefined;
    const { handleCount } = wiring;
    handleCount.current += 1;
    if (handleCount.current > 1) {
      try {
        if (process.env.NODE_ENV !== 'production') {
          warnOnce(
            'A track control panel has more than one reorder handle (<TrackReorderGrip /> or ' +
              'useTrackReorderHandle()): each registers the track as the same sortable item. ' +
              'Render one per panel.'
          );
        }
      } catch {
        // No `process` (no bundler): a production page.
      }
    }
    return () => {
      handleCount.current -= 1;
    };
  }, [wiring]);

  // The slot draws itself lifted (opaque, with a shadow) while it is dragged.
  useEffect(() => {
    if (!wiring) return undefined;
    wiring.setDragSource(isDragSource);
    return () => wiring.setDragSource(false);
  }, [isDragSource, wiring]);

  // The place under the pointer, looked for on every frame of the drag: a
  // scroll (dnd-kit's own at the edge of the page included) moves the rows with
  // no pointer event (#615). The sorting plugin takes a few renders for a move,
  // and the next frame asks again.
  useEffect(() => {
    if (!isDragSource) return undefined;
    const look = () => {
      frame = requestAnimationFrame(look);
      const { manager } = item;
      if (!manager?.dragOperation.status.dragging) return;
      const index = dropIndex(manager.dragOperation.position.current.y);
      if (index !== null && index !== item.index) dropOnIndex(manager, index);
    };
    let frame = requestAnimationFrame(look);
    return () => cancelAnimationFrame(frame);
  }, [dropIndex, isDragSource, item]);

  // The sorting plugin moves the slot in the DOM, outside React, so what has
  // the focus in it (the grip, pressed) loses it to <body>. It goes back when
  // the drag is over, dropped or cancelled, as in <daw-editor>, whose rows keep
  // their place in the DOM until the drop (#1256).
  useEffect(() => {
    const element = wiring?.elementRef.current;
    if (!isDragSource || !element) return undefined;
    return holdFocus(element.ownerDocument, (el) => el === element) ?? undefined;
  }, [isDragSource, wiring]);

  // `feedback: 'move'` opts out of dnd-kit's placeholder — and with it the
  // plugin's own popover-recovery MutationObserver, which is only created
  // when a placeholder exists. OptimisticSortingPlugin's mid-drag
  // insertAdjacentElement splices force-dismiss the top-layer popover
  // (eventlessly, per spec), leaving the dragged row UA-hidden
  // (`[popover]:not(:popover-open) { display: none }`) for the rest of the
  // drag. Run our own healer while this row is the drag source.
  useEffect(() => {
    const element = wiring?.elementRef.current;
    if (!isDragSource || !element) return undefined;
    return createDragPopoverHealer(element);
  }, [isDragSource, wiring]);

  return { handleRef, isDragSource };
}
