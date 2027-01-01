import React from 'react';
import { warnNoTempo } from '../utils/annotationBeatBased';
import { flushSync } from 'react-dom';
import type { DragStartEvent, DragMoveEvent, DragEndEvent } from '@dnd-kit/abstract';
import type { DragDropManager } from '@dnd-kit/dom';
import {
  annotationProblemMessage,
  annotationsBeforeEdgeDrag,
  annotationsDuringEdgeDrag,
  moveAnnotationEdgeDrag,
  renamedAnnotationEdgeDrag,
  secondsMoved,
  startAnnotationEdgeDrag,
  storedAnnotationEdgeDrag,
  updateAnnotationsIfValid,
  type AnnotationData,
  type AnnotationEdge,
  type AnnotationEdgeDrag,
  type AnnotationStore,
  type TimelineAxis,
  type ValueSourceHandle,
} from '@waveform-playlist/core';
import {
  ArrangementContext,
  BLOCKED,
  useAnnotationOptionsOptional,
  useDragGuardOptional,
  usePlayoutAdapterSource,
  useSongTempoSource,
  useZoomOptional,
} from '../contexts/providerContexts';
import { elementOfDrag, isCanceledRelease, useAxisChange } from '../providerInternals/dragOutdated';
import { createDragEnds, isDragOver } from '../providerInternals/dragOver';
import { useViewEdgeSnap } from './useSnapFunction';

/**
 * Where an annotation edge drag shows its moves while it is in progress:
 * the store's current annotations with the drag's moves on top, or `null`
 * when no drag is running. Both providers have one (`annotationPreview` in their controls).
 */
export type AnnotationPreviewHandle = ValueSourceHandle<AnnotationData[] | null>;

interface UseAnnotationDragHandlersOptions {
  /**
   * The owner of the annotations (`usePlaybackControls().annotationStore`).
   * The drag writes only the bounds it moved, by id, onto the store's list
   * as it is at the time of the write (#867). Without a store the handlers
   * do nothing.
   */
  store: AnnotationStore | undefined;
  /** Where the annotations are drawn: what `useTimelineAxis()` returns. */
  axis: TimelineAxis;
  /** How far an end may be moved, in seconds; `Infinity` for no end but the
   *  last time below 2^22 s, the limit of an annotation's times (core's
   *  `updateAnnotationBoundaries`, #1141). The multitrack views pass `Infinity`
   *  (#851); `<MediaElementWaveform />` passes the audio's length. */
  duration: number;
  linkEndpoints: boolean;
  /**
   * Pass the provider's `annotationPreview` to keep the drag out of your own
   * state: each move is published there (the built-in annotation boxes and
   * list follow it), and the annotations are written once, on release.
   * Without it they are written on every move, which re-renders whatever
   * reads them for each one.
   */
  preview?: AnnotationPreviewHandle;
}

/** What `DragDropProvider` gives its handlers after the event. */
type DragManager = Pick<DragDropManager, 'actions'>;

interface DragState {
  /** @dnd-kit's own drag, which ends with this one; none where the caller does not pass it on. */
  manager: DragManager | undefined;
  /** The store the drag began on: a drag ends when the provider's store changes. */
  store: AnnotationStore;
  /** The preview it began with, which shows it; without one its moves go into the store. */
  preview: AnnotationPreviewHandle | undefined;
  /** Core's record of the drag: the dragged edge, what it has moved, what Escape puts back. */
  edges: AnnotationEdgeDrag;
  /**
   * True while the drag writes its own move: what the store holds then is the
   * answer to it (`beforeChange`), no change by the app.
   */
  isWriting: boolean;
  /** A refused write of this drag has warned: the drag warns once, not on every move. */
  warned: boolean;
}

/** A release that is not stored yet, and the preview that shows it. */
interface ReleasedEdge {
  preview: AnnotationPreviewHandle;
  commit: () => void;
}

/**
 * One write of the drag. A list that breaks a rule of a list (#960: an
 * annotation the app added where Escape puts an edge back, or under the
 * preview after the last move) changes nothing, with one warning per drag.
 * Returns whether the write landed.
 */
function writeDrag(
  drag: DragState,
  fn: (current: readonly AnnotationData[]) => readonly AnnotationData[]
): boolean {
  const problem = updateAnnotationsIfValid(drag.store, fn);
  if (!problem) return true;
  if (!drag.warned) {
    drag.warned = true;
    console.warn(
      '[waveform-playlist] ' + annotationProblemMessage(problem) + ' The change is refused.'
    );
  }
  return false;
}

/**
 * True when the held edge may not be dragged any more: `editable` of its box went
 * off, also between the press and the first move (@dnd-kit asks at the press only).
 */
const isSwitchedOff = (event: DragMoveEvent | DragEndEvent): boolean =>
  event.operation.source?.disabled === true;

/** Ends @dnd-kit's own drag: it would keep the grabbing cursor over the page until the release. */
const stopDrag = (manager: DragManager | undefined) => manager?.actions.stop({ canceled: true });

/** Takes back what a drag without a preview has written, the neighbours it moved included. */
function writeBack(drag: DragState): void {
  writeDrag(drag, (current) => annotationsBeforeEdgeDrag(drag.edges, current));
}

/**
 * The drag has ended without a release, by a change that stands (the app's new
 * times, its removal, another store, an unmount): what the drag wrote itself
 * goes back, as in `<daw-editor>`. In a microtask, before the next paint: a
 * write inside the notification of the app's change would reach the subscribers
 * after this one before that change does. Until then a new id is followed, also
 * one that was the dragged annotation's (so the record names none by then). Of
 * a drag with a preview nothing is stored, and this changes nothing.
 */
function writeBackSoon(drag: DragState): void {
  drag.edges = { ...drag.edges, id: '' };
  const unsubscribe = drag.store.subscribe((change) => {
    if (change?.renamed) drag.edges = renamedAnnotationEdgeDrag(drag.edges, change.renamed);
  });
  queueMicrotask(() => {
    unsubscribe();
    try {
      writeBack(drag);
    } catch (error) {
      console.warn('[waveform-playlist] Error putting back an annotation edge drag:', error);
    }
  });
}

/**
 * Stores one move of a drag without a preview; the drag goes on from what the
 * store holds then. The record is set before the write, which can bring a
 * rename (a subscriber's). A write that is refused, or a `beforeChange` that
 * throws, leaves the drag where it was.
 */
function storeMove(
  drag: DragState,
  moved: { list: readonly AnnotationData[]; drag: AnnotationEdgeDrag }
): void {
  const { edges } = drag;
  let landed = false;
  drag.edges = moved.drag;
  drag.isWriting = true;
  try {
    landed = writeDrag(drag, () => moved.list);
  } finally {
    drag.isWriting = false;
    drag.edges = landed ? storedAnnotationEdgeDrag(drag.edges, drag.store.getAnnotations()) : edges;
  }
}

/**
 * Custom hook for handling annotation drag operations (boundary trimming)
 *
 * Provides drag handlers for use with @dnd-kit/react DragDropProvider.
 * Handles annotation boundary resizing with linked endpoints support.
 * A cancelled drag (Escape, another zoom, `editable` switched off, a release where
 * the page has hidden the edge, a change of the tempo, an engine that leaves) puts
 * back every annotation it moved; so does every other end but a release: the app
 * removes the dragged annotation or gives it other times (those stay), the store
 * changes, the component unmounts.
 * `onDragEnd` may be called later with the same event, until the next drag is released.
 * Not called, a drag with a `preview` stores nothing; without one its moves are stored.
 * The edge snaps with the view's `snap` (`ClipInteractionOptions`,
 * `ClipInteractionProvider`) above the caller, as in the built-in boxes.
 *
 * @example
 * ```tsx
 * const { annotationStore, annotationPreview } = usePlaybackControls();
 * const { onDragStart, onDragMove, onDragEnd } = useAnnotationDragHandlers({
 *   store: annotationStore,
 *   preview: annotationPreview,
 *   axis,
 *   duration,
 *   linkEndpoints,
 * });
 *
 * return (
 *   <DragDropProvider
 *     onDragStart={onDragStart}
 *     onDragMove={onDragMove}
 *     onDragEnd={onDragEnd}
 *     modifiers={HORIZONTAL_ONLY} // const HORIZONTAL_ONLY = [RestrictToHorizontalAxis], outside the component
 *   >
 *     {renderAnnotations()}
 *   </DragDropProvider>
 * );
 * ```
 */
export function useAnnotationDragHandlers({
  store,
  axis,
  duration,
  linkEndpoints,
  preview,
}: UseAnnotationDragHandlersOptions) {
  const edgeSnap = useViewEdgeSnap(axis);
  const dragRef = React.useRef<DragState | null>(null);
  // An app's own `onDragEnd` may call ours later, or not at all.
  const [dragEnds] = React.useState(() =>
    createDragEnds(
      ({ annotationId }) =>
        storeRef.current?.getAnnotations().some(({ id }) => id === annotationId) ?? false
    )
  );
  const endOfRef = React.useRef<(event: DragEndEvent) => ReleasedEdge | null>(() => null);

  // Read through refs so the handlers keep their identity for the whole drag. The
  // committed ones: a render that is not finished (a transition) is not on the screen.
  const storeRef = React.useRef(store);
  const previewRef = React.useRef(preview);
  React.useLayoutEffect(() => {
    storeRef.current = store;
    previewRef.current = preview;
  }, [store, preview]);

  /** End the drag and clear its preview; what it has written stays. */
  const release = React.useCallback(() => {
    const drag = dragRef.current;
    dragRef.current = null;
    drag?.preview?.publish(null);
  }, []);

  /** End the drag by a change that stands; what the drag wrote goes back. */
  const abandon = React.useCallback(() => {
    const drag = dragRef.current;
    if (!drag) return;
    release();
    writeBackSoon(drag);
  }, [release]);

  /** End the drag as Escape does. */
  const cancel = React.useCallback(() => {
    const drag = dragRef.current;
    if (!drag) return;
    release();
    try {
      // Of a drag with a preview nothing is stored, and this changes nothing.
      writeBack(drag);
    } finally {
      stopDrag(drag.manager);
    }
  }, [release]);

  // The drag follows its store (#867). A change made elsewhere is drawn at
  // once under the drag's moves (maintainer, 2026-11-24). When the dragged
  // annotation gets other times (#1099), or the provider is given another
  // store, or the component unmounts, or it is removed (or the list cleared),
  // the drag ends and what it wrote goes back. A new id of the dragged one cancels it, as in
  // <daw-editor>; any other annotation is followed to its new id, and a removed
  // one is let go.
  React.useEffect(() => {
    if (!store) return;
    const unsubscribe = store.subscribe((change) => {
      const drag = dragRef.current;
      if (!drag || drag.store !== store) return;
      const renamed = change?.renamed;
      const isDragged = renamed?.has(drag.edges.id);
      if (renamed) drag.edges = renamedAnnotationEdgeDrag(drag.edges, renamed);
      if (drag.isWriting) {
        drag.edges = storedAnnotationEdgeDrag(drag.edges, store.getAnnotations());
      }
      if (isDragged) {
        cancel();
        return;
      }
      const list = annotationsDuringEdgeDrag(drag.edges, store.getAnnotations());
      if (!list) {
        abandon();
        stopDrag(drag.manager);
        return;
      }
      const shown = drag.preview;
      if (shown && shown.source.getSnapshot() !== null) shown.publish(list as AnnotationData[]);
    });
    return () => {
      unsubscribe();
      abandon();
    };
  }, [store, abandon, cancel]);

  // A change of the tempo cancels the drag, as in <daw-editor>: the times the
  // edge is dragged over are other ones now. (A rule of the app that throws
  // here is caught by the arrangement, with a warning.)
  const arrangement = React.use(ArrangementContext);
  React.useEffect(() => {
    if (!arrangement || arrangement === BLOCKED) return;
    return arrangement.subscribe((change) => {
      if (change?.type === 'recompute') cancel();
    });
  }, [arrangement, cancel]);

  // So does an engine that leaves, for another one or for none (#1099).
  const adapters = usePlayoutAdapterSource();
  React.useEffect(() => adapters?.onLeaves(cancel), [adapters, cancel]);

  // And another `musicalTime` of `MediaElementProvider`, in the commit that brings
  // it: the provider's own effect, which runs after this one, derives the seconds.
  const songTempo = useSongTempoSource();
  React.useLayoutEffect(() => cancel(), [songTempo, cancel]);

  // And `editable` switched off, as clip editing for a held clip.
  const isEditable = useAnnotationOptionsOptional()?.editable;
  React.useLayoutEffect(() => {
    if (isEditable === false) cancel();
  }, [isEditable, cancel]);

  // Escape is the held edge's before it is a key of the box in focus, which would
  // deselect and keep it from @dnd-kit. A cancelled drag is all it does: every
  // shortcut passes over a key whose default is prevented.
  React.useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || !dragRef.current) return;
      event.preventDefault();
      cancel();
    };
    document.addEventListener('keydown', onKeyDown, true);
    return () => document.removeEventListener('keydown', onKeyDown, true);
  }, [cancel]);

  // And another zoom, or another spacing: not an axis that was only made again.
  const cancelMoved = React.useCallback<Parameters<typeof useAxisChange>[1]>(
    (isMoved) => {
      const start = dragRef.current?.edges.from.seconds;
      if (start !== undefined && isMoved({ start, duration: 0 })) cancel();
    },
    [cancel]
  );
  useAxisChange(axis, cancelMoved);
  const dragGuard = useDragGuardOptional();
  // The provider's, not the option: the guard compares it with the one asked for.
  const drawnZoom = useZoomOptional()?.samplesPerPixel;

  // A drag that never ends (its component unmounts mid-drag, or gets another
  // preview) must not leave its preview on screen.
  React.useEffect(() => abandon, [preview, abandon]);

  const onDragStart = React.useCallback(
    (event: DragStartEvent, manager?: DragManager) => {
      // One with no end before this start: its moves go back before the list is read.
      // @dnd-kit's drag is the new one by now.
      if (dragRef.current) dragRef.current.manager = undefined;
      cancel();
      const data = event.operation.source?.data as
        | { annotationId: string; edge: AnnotationEdge }
        | undefined;

      const owner = storeRef.current;
      if (!owner || !data || isDragOver(event)) return;
      // By id: the store can hold another order than the boxes on the screen.
      const edges = startAnnotationEdgeDrag(owner.getAnnotations(), data.annotationId, data.edge);
      if (!edges) return;
      if (edges.from.beat !== null && !songTempo) {
        warnNoTempo(edges.id);
        stopDrag(manager);
        return;
      }
      dragRef.current = {
        manager,
        store: owner,
        preview: previewRef.current,
        edges,
        isWriting: false,
        warned: false,
      };
      dragEnds.watch(event, (end) => {
        if (!dragRef.current) return null;
        if (!end) {
          abandon();
          return null;
        }
        const released = endOfRef.current(end);
        released?.preview.publish(null);
        return released?.commit ?? (() => {});
      });
    },
    [songTempo, cancel, abandon, dragEnds]
  );

  const onDragMove = React.useCallback(
    (event: DragMoveEvent) => {
      const drag = dragRef.current;
      if (!drag) return;
      if (drag.store !== storeRef.current) {
        abandon();
        return;
      }
      if (isSwitchedOff(event)) {
        cancel();
        return;
      }
      // The next drawing cancels it: a move writes nothing more.
      if (drawnZoom !== undefined && dragGuard?.isZooming(drawnZoom)) return;

      // The dragmove event is dispatched BEFORE position.current is updated (happens
      // in a microtask), so the snapshot's position.current is stale. Use event.to
      // (the pointer's current coordinates from the sensor) for the correct position.
      const currentX = event.to?.x ?? event.operation.position.current.x;
      const rawDeltaX = currentX - event.operation.position.initial.x;
      // A pointer at its press moves nothing (no preview either, until it has moved).
      if (rawDeltaX === 0 && drag.edges.touched.size === 0) return;

      const tempo = songTempo?.() ?? null;
      const moved = moveAnnotationEdgeDrag(drag.edges, drag.store.getAnnotations(), {
        // Even bars are even in beats; even time goes through the seconds.
        by: {
          seconds: secondsMoved(axis, drag.edges.from.seconds, rawDeltaX),
          beats: axis.timebase === 'beats' ? axis.beatAtPixel(rawDeltaX) : undefined,
        },
        tempo,
        snap: edgeSnap,
        linkEndpoints,
        duration,
      });
      if (!moved) {
        abandon();
        return;
      }
      if (!drag.preview) {
        storeMove(drag, moved);
        return;
      }
      drag.edges = moved.drag;
      drag.preview.publish(moved.list as AnnotationData[]);
    },
    [axis, duration, linkEndpoints, abandon, cancel, edgeSnap, songTempo, dragGuard, drawnZoom]
  );

  /**
   * Ends the drag. Of a release that a preview shows it returns what stores it, by id
   * and in seconds or beats, and the preview, still to be cleared. Of any other there is
   * nothing left to do: a drag without a preview has stored its moves as they happened.
   */
  const endOf = React.useCallback(
    (event: DragEndEvent): ReleasedEdge | null => {
      const drag = dragRef.current;
      if (!drag) return null;
      if (drag.store !== storeRef.current) {
        abandon();
        return null;
      }
      dragRef.current = null;

      const isCanceled =
        isSwitchedOff(event) ||
        isCanceledRelease(event, elementOfDrag(event), dragGuard, drawnZoom);
      const { preview } = drag;
      if (!preview) {
        if (isCanceled) writeBack(drag);
        return null;
      }
      if (preview.source.getSnapshot() === null) return null;
      if (isCanceled) {
        preview.publish(null);
        return null;
      }
      // Only what the drag moved, onto the list as it is when it is stored (#867).
      const commit = () =>
        void writeDrag(
          drag,
          (current) => annotationsDuringEdgeDrag(drag.edges, current) ?? current
        );
      return { preview, commit };
    },
    [abandon, dragGuard, drawnZoom]
  );
  React.useLayoutEffect(() => {
    endOfRef.current = endOf;
  }, [endOf]);

  const onDragEnd = React.useCallback(
    (event: DragEndEvent) => {
      const released = dragEnds.isNow(event) ? endOf(event) : null;
      if (!released) return;
      // Committed and cleared in one synchronous render. dnd-kit calls this
      // inside `startTransition`, so a row of the app's own that keeps the
      // store's list in state would draw the cleared preview first, over the
      // old positions (#855). The built-in boxes read both with
      // `useSyncExternalStore` and draw them together with or without this.
      flushSync(() => {
        // The preview is cleared also when the app's rule throws.
        try {
          released.commit();
        } finally {
          released.preview.publish(null);
        }
      });
    },
    [dragEnds, endOf]
  );

  return {
    onDragStart,
    onDragMove,
    onDragEnd,
  };
}
