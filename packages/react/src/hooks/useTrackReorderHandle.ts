import { use, useCallback, useEffect, useLayoutEffect, useRef } from 'react';
import { useDraggable } from '@dnd-kit/react';
import { RestrictToVerticalAxis } from '@dnd-kit/abstract/modifiers';
import { Feedback } from '@dnd-kit/dom';
import { getFrameTransform } from '@dnd-kit/dom/utilities';
import { trackDropIndex } from '@waveform-playlist/core';
import type { TrackId } from '@waveform-playlist/core';
import type { TrackReorderData } from '../utils/clipDragData';
import { warnOnce } from '../components/partWarnings';
import { cancelDragWithoutRender } from '../providerInternals/useClipDragsOfView';
import { useProviderGatedDragRefs } from '../ui/index';
import { useFocusKeptThroughDrag } from '../ui/hooks/useFocusKeptThroughDrag';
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
// 'move', not the default: that one puts a placeholder into the DOM and
// replaces it with the slot at the end, on nodes that React owns and orders.
// Not 'none', as the boundary trims have: the slot would stay where it is.
const MOVE_PLUGINS = [Feedback.configure({ feedback: 'move', dropAnimation: null })];

/** Core's rule for the drop place, as in `<daw-editor>`. */
function dropIndexOf(
  trackId: TrackId,
  pointerY: number,
  wiring: TrackSlotWiring | null
): number | null {
  const rows = wiring?.measureRows();
  const from = rows ? rows.ids.indexOf(trackId) : -1;
  if (!rows || from === -1) return null;
  // dnd-kit counts the pointer from the top of its own page, a view drawn into
  // an iframe included; the rows are measured in the document they are in.
  const frame = getFrameTransform(wiring?.elementRef.current ?? undefined);
  const viewportY = (pointerY - frame.y) / frame.scaleY;
  return trackDropIndex(rows.heights, from, (viewportY - rows.top) / rows.scale);
}

/**
 * Makes the track whose control panel the caller is part of a vertically
 * draggable item in the ambient `DragDropProvider` (`ClipInteractionProvider`),
 * dragged by the element `handleRef` is attached to (#687; it replaces
 * `SortableTrackControls`). `<TrackReorderGrip />` is this hook with the
 * built-in grip; call it yourself for a grip of your own. Once per panel: two
 * calls for one track register the same draggable id twice.
 *
 * The item that moves is the slot `<WaveformTrackControls>` draws around the
 * panel (the keyed element React reorders, #796), not an element of the
 * caller. The per-source modifiers REPLACE the
 * provider's clip modifiers for this operation, so track drags are
 * vertical-only and skip clip collision and snap. Data kind 'track-reorder'
 * is the discriminator the shared drag handlers branch on.
 *
 * Not a dnd-kit sortable: the place is core's rule over the rows as they are
 * (#615), and a sortable's plugin moves the nodes in the DOM during the drag,
 * outside React, which left them in another order than the tracks when a track
 * was removed meanwhile.
 */
export function useTrackReorderHandle(): TrackReorderHandle {
  const { id } = useTrack();
  const wiring = use(TrackSlotWiringContext);
  const dropIndex = useCallback(
    (pointerY: number) => dropIndexOf(id, pointerY, wiring),
    [id, wiring]
  );
  const data: TrackReorderData = { kind: 'track-reorder', trackId: id, dropIndex };
  const dragId = `track-reorder-${id}`;
  const draggable = useDraggable({
    id: dragId,
    data,
    modifiers: [RestrictToVerticalAxis],
    plugins: MOVE_PLUGINS,
  });
  const { isDragSource, draggable: item } = draggable;
  // The slot and the grip reach dnd-kit only under a DragDropProvider: with
  // none (a panel with no ClipInteractionProvider, where the grip's buttons
  // still move the track), they would register with dnd-kit's default
  // manager and get its keyboard instructions and `aria-pressed` (#1112).
  const gate = useProviderGatedDragRefs();
  const ref = gate(draggable.ref);
  const handleRef = gate(draggable.handleRef);

  // The item is the slot's element, which the part owns: the keyed
  // `ControlSlot`, the node React orders (#796). It is handed to
  // dnd-kit here, after the commit that mounted it. Not in a layout
  // effect: a child's layout effects run before React attaches its parent's
  // ref, so the slot's element would still be null on the first mount (tried:
  // no drag started at all).
  useEffect(() => {
    if (!wiring) return undefined;
    ref(wiring.elementRef.current);
    return () => ref(null);
  }, [ref, wiring]);

  // One handle per panel: a second one registers the same draggable id again.
  useEffect(() => {
    if (!wiring) return undefined;
    const { handleCount } = wiring;
    handleCount.current += 1;
    if (handleCount.current > 1) {
      try {
        if (process.env.NODE_ENV !== 'production') {
          warnOnce(
            'A track control panel has more than one reorder handle (<TrackReorderGrip /> or ' +
              'useTrackReorderHandle()): each registers the track as the same draggable item. ' +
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

  // The preview: the place under the pointer, looked for on every frame of the
  // drag, since a scroll (dnd-kit's own at the edge of the page included) moves
  // the rows with no pointer event (#615). From the frame after dnd-kit has
  // lifted the slot, which copies the slot's transition, up to the release:
  // dnd-kit is still `dragging` for some renders after `dragend`, and a preview
  // set then would stay.
  useEffect(() => {
    const manager = item.manager;
    if (!wiring || !isDragSource || !manager) return undefined;
    let shown: number | null = null;
    const look = () => {
      frame = requestAnimationFrame(look);
      const { status, position } = manager.dragOperation;
      if (!status.dragging) return;
      const index = dropIndex(position.current.y);
      if (index === null || index === shown) return;
      shown = index;
      wiring.previewDrop(id, index);
    };
    let frame = requestAnimationFrame(look);
    const unsubscribe = manager.monitor.addEventListener('dragend', () =>
      cancelAnimationFrame(frame)
    );
    return () => {
      cancelAnimationFrame(frame);
      unsubscribe();
      wiring.previewDrop(id, null);
    };
  }, [dropIndex, id, isDragSource, item, wiring]);

  // A handle that leaves the page during its drag, or is hidden by React, cancels
  // it, as a grip of <daw-editor> does. After the commit: the cancel has React
  // render at once, and StrictMode takes a slot it has moved out and back in
  // within one commit.
  const isGoneRef = useRef(false);
  useLayoutEffect(() => {
    const manager = item.manager;
    isGoneRef.current = false;
    if (!manager) return undefined;
    return () => {
      isGoneRef.current = true;
      queueMicrotask(() => {
        if (!isGoneRef.current || manager.dragOperation.source?.id !== dragId) return;
        cancelDragWithoutRender(manager);
      });
    };
  }, [dragId, item]);

  // React's reorder at the drop moves the slot of a track that goes down, and a
  // node that is moved loses the focus in it (the grip, pressed) to <body>. It
  // goes back when the drag is over, as in <daw-editor> (#1256).
  useFocusKeptThroughDrag(wiring?.elementRef, isDragSource);

  return { handleRef, isDragSource };
}
