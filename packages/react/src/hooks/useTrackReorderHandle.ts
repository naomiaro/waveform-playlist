import { use, useEffect, useId, useLayoutEffect, useRef } from 'react';
import { useDraggable } from '@dnd-kit/react';
import { RestrictToVerticalAxis } from '@dnd-kit/abstract/modifiers';
import { Feedback } from '@dnd-kit/dom';
import { getFrameTransform } from '@dnd-kit/dom/utilities';
import { trackDropIndex } from '@waveform-playlist/core';
import type { TrackId } from '@waveform-playlist/core';
import type { TrackReorderData } from '../utils/clipDragData';
import { destroyAfterCommit } from '../providerInternals/DestroyAfterCommit';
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
function dropIndexOf(trackId: TrackId, pointerY: number, wiring: TrackSlotWiring): number | null {
  const rows = wiring.measureRows();
  const from = rows ? rows.ids.indexOf(trackId) : -1;
  if (!rows || from === -1) return null;
  // dnd-kit counts the pointer from the top of its own page, a view drawn into
  // an iframe included; the rows are measured in the document they are in.
  const frame = getFrameTransform(wiring.elementRef.current ?? undefined);
  const viewportY = (pointerY - frame.y) / frame.scaleY;
  return trackDropIndex(rows.heights, from, (viewportY - rows.top) / rows.scale);
}

/**
 * Makes the track whose control panel the caller is part of a vertically
 * draggable item in the `DragDropProvider` around it, dragged by the element
 * `handleRef` is attached to (#687; it replaces `SortableTrackControls`).
 * `<TrackReorderGrip />` is this hook with the built-in grip; call it yourself
 * for a grip of your own.
 *
 * The handle carries the drag out: it selects the track, shows where it would
 * land and reorders the tracks at the drop, as one undo step. So the provider can
 * be `ClipInteractionProvider` or a `DragDropProvider` of the app's own, which
 * needs no handler for it. With no provider nothing drags.
 *
 * The item that moves is the slot `<WaveformTrackControls>` draws around the
 * panel (the keyed element React reorders, #796), not an element of the
 * caller. The per-source modifiers REPLACE the
 * provider's clip modifiers for this operation, so track drags are
 * vertical-only and skip clip collision and snap. By the data kind
 * 'track-reorder' the clip handlers leave the drag alone.
 *
 * Not a dnd-kit sortable: the place is core's rule over the rows as they are
 * (#615), and a sortable's plugin moves the nodes in the DOM during the drag,
 * outside React, which left them in another order than the tracks when a track
 * was removed meanwhile.
 */
export function useTrackReorderHandle(): TrackReorderHandle {
  const { id } = useTrack();
  const wiring = use(TrackSlotWiringContext);
  const data: TrackReorderData = { kind: 'track-reorder', trackId: id };
  // One per handle: views under one provider each have a handle of the track, and
  // dnd-kit listens to the last draggable of an id only.
  const dragId = `track-reorder-${id}-${useId()}`;
  const draggable = useDraggable({
    id: dragId,
    data,
    modifiers: [RestrictToVerticalAxis],
    plugins: MOVE_PLUGINS,
  });
  const { isDragSource, draggable: item } = draggable;
  // The slot and the grip reach dnd-kit only under a DragDropProvider: with
  // none (the grip's buttons still move the track), they would register with
  // dnd-kit's default manager and get its keyboard instructions and
  // `aria-pressed` (#1112).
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

  // The slot draws itself lifted (opaque, with a shadow) while it is dragged. Only
  // the held handle says so: the slot can have others, which come and go.
  useEffect(() => {
    if (!wiring || !isDragSource) return undefined;
    wiring.setDragSource(true);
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
      const { status, position, controller } = manager.dragOperation;
      if (!status.dragging || !controller || controller.signal.aborted) return;
      const index = dropIndexOf(id, position.current.y, wiring);
      if (index === null || index === shown) return;
      shown = index;
      wiring.previewDrop(id, index);
    };
    let frame = requestAnimationFrame(look);
    return () => {
      cancelAnimationFrame(frame);
      wiring.previewDrop(id, null);
    };
  }, [id, isDragSource, item, wiring]);

  // The held handle carries the drag out, under any `DragDropProvider`. dnd-kit
  // aborts the operation's signal and then calls the `dragend` listeners there are:
  // one added at the abort hears the end of this drag only, whatever has become of
  // the handle, and hears it last, after the handlers of the provider and of
  // `useDragDropMonitor`, which subscribes an inline one again at each render. So an
  // app's own reorder comes first, and stands.
  useEffect(() => {
    const manager = item.manager;
    if (!wiring || !manager) return undefined;
    const { monitor } = manager;
    return monitor.addEventListener('dragstart', ({ operation }) => {
      if (operation.source?.id !== dragId) return;
      // A listener before this one has cancelled the drag: its end is over.
      const signal = manager.dragOperation.controller?.signal;
      if (!signal || signal.aborted) return;
      destroyAfterCommit(manager);
      const end = wiring.beginDrag(id, () => manager.actions.stop({ canceled: true }));
      const onAbort = () => {
        let hasEnded = false;
        const endOnce = (toIndex: number | null) => {
          if (hasEnded) return;
          hasEnded = true;
          stopListening();
          end(toIndex);
        };
        const stopListening = monitor.addEventListener('dragend', (event) => {
          const { y } = event.operation.position.current;
          endOnce(event.canceled ? null : dropIndexOf(id, y, wiring));
        });
        // An app's monitor that throws stops dnd-kit before it gets here.
        queueMicrotask(() => endOnce(null));
      };
      signal.addEventListener('abort', onAbort, { once: true });
    });
  }, [dragId, id, item, wiring]);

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
