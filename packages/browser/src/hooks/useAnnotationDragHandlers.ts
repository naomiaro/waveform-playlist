import React from 'react';
import { warnTickBased } from '../utils/annotationTickBased';
import { flushSync } from 'react-dom';
import type { DragStartEvent, DragMoveEvent, DragEndEvent } from '@dnd-kit/abstract';
import {
  annotationProblemMessage,
  changedTickBasedAnnotation,
  DEFAULT_SAMPLE_RATE,
  applyAnnotationBounds,
  isTickBasedAnnotation,
  updateAnnotationBoundaries,
  updateAnnotationsIfValid,
  type AnnotationBoundsChange,
  type AnnotationData,
  type AnnotationStore,
  type ValueSourceHandle,
} from '@waveform-playlist/core';
import { ArrangementContext, BLOCKED } from '../contexts/providerContexts';
import { useViewSnap } from './useSnapFunction';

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
  samplesPerPixel: number;
  /** Sample rate for pixel-to-time conversion. Providers pass the real rate from
   *  context; defaults to 48000 (the engine default) for out-of-provider usage. */
  sampleRate?: number;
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

interface DragState {
  /** The store the drag began on: a drag ends when the provider's store changes. */
  store: AnnotationStore;
  /**
   * For each touched annotation, the bounds Escape puts back: those it had
   * when the drag first moved it, or, for a neighbour, those the app has given
   * it since.
   */
  before: Map<string, { start: number; end: number }>;
  /**
   * The bounds of every annotation the drag has moved so far, by id, the
   * dragged one included. Kept for an annotation even when it is moved back
   * to where it was, so the next write and Escape include it.
   */
  touched: Map<string, AnnotationBoundsChange>;
  /**
   * For each touched neighbour, the bounds the store held for it when the drag
   * last wrote it (or, before any write, when the drag first moved it). A
   * bound that differs in the store is one the app moved: the drag lets it go.
   */
  seen: Map<string, { start: number; end: number }>;
  /** A refused write of this drag has warned: the drag warns once, not on every move. */
  warned: boolean;
  draggedId: string;
  edge: 'start' | 'end';
  /** The dragged annotation's bounds when the drag began. */
  start: number;
  end: number;
}

/**
 * One write of the drag. A list that breaks a rule of a list (#960: an
 * annotation the app added where Escape puts an edge back, or under the
 * preview after the last move, or over the dragged annotation after the app
 * moved it) changes nothing, with one warning per drag. Returns whether the
 * write landed.
 */
function writeDrag(
  drag: DragState,
  fn: (current: readonly AnnotationData[]) => readonly AnnotationData[]
): boolean {
  // A drag begun on a seconds-based list can meet a tick-based one, when the
  // app converts the list during the drag: its times are not written either.
  const refused = { tickBased: null as string | null };
  const problem = updateAnnotationsIfValid(drag.store, (current) => {
    const next = fn(current);
    const tickBased = changedTickBasedAnnotation(current, next);
    if (tickBased === null) return next;
    refused.tickBased = tickBased;
    return current;
  });
  if (refused.tickBased !== null) {
    if (!drag.warned) {
      drag.warned = true;
      warnTickBased(refused.tickBased);
    }
    return false;
  }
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
 * Lets go of every bound of a touched neighbour the app moved since the drag
 * last wrote it, and of a neighbour it removed: the next move meets it where
 * the app put it, and Escape and the release leave it there (a neighbour the
 * app moved is met "from where it is now", maintainer, 2026-11-24). Its other
 * bound stays the drag's. The dragged annotation stays touched.
 */
function releaseAppMoved(drag: DragState): void {
  const now = new Map(drag.store.getAnnotations().map((a) => [a.id, a]));
  for (const id of [...drag.touched.keys()]) {
    if (id === drag.draggedId) continue;
    const held = now.get(id);
    const seen = drag.seen.get(id);
    const before = drag.before.get(id);
    const touched = drag.touched.get(id);
    const startMoved = held?.start !== seen?.start;
    const endMoved = held?.end !== seen?.end;
    if (held && before && touched && !(startMoved && endMoved)) {
      if (!startMoved && !endMoved) continue;
      const kept = (bounds: { start: number; end: number }) => ({
        start: startMoved ? held.start : bounds.start,
        end: endMoved ? held.end : bounds.end,
      });
      drag.touched.set(id, { id, ...kept(touched) });
      drag.before.set(id, kept(before));
      drag.seen.set(id, { start: held.start, end: held.end });
      continue;
    }
    drag.touched.delete(id);
    drag.seen.delete(id);
    drag.before.delete(id);
  }
}

/** The drag's touched bounds as a list of changes. */
function touchedChanges(drag: DragState): AnnotationBoundsChange[] {
  return [...drag.touched.values()];
}

/** The touched ids with the bounds Escape puts back. */
function boundsBefore(drag: DragState): AnnotationBoundsChange[] {
  return [...drag.touched.keys()].flatMap((id) => {
    const old = drag.before.get(id);
    return old ? [{ id, ...old }] : [];
  });
}

/** Takes back what a drag without a preview has written, the neighbours it moved included. */
function writeBack(drag: DragState): void {
  releaseAppMoved(drag);
  const restore = boundsBefore(drag);
  writeDrag(drag, (current) => applyAnnotationBounds(current, restore));
}

/** The store's current list with the drag's moves on top. */
function shownDuringDrag(drag: DragState): readonly AnnotationData[] {
  return applyAnnotationBounds(drag.store.getAnnotations(), touchedChanges(drag));
}

/**
 * Custom hook for handling annotation drag operations (boundary trimming)
 *
 * Provides drag handlers for use with @dnd-kit/react DragDropProvider.
 * Handles annotation boundary resizing with linked endpoints support.
 * A cancelled drag (Escape, a change of the tempo) puts back every annotation it moved.
 * The edge snaps with the view's `snap` (`ClipInteractionOptions`,
 * `ClipInteractionProvider`) above the caller, as in the built-in boxes.
 *
 * @example
 * ```tsx
 * const { annotationStore, annotationPreview } = usePlaybackControls();
 * const { onDragStart, onDragMove, onDragEnd } = useAnnotationDragHandlers({
 *   store: annotationStore,
 *   preview: annotationPreview,
 *   samplesPerPixel,
 *   sampleRate,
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
  samplesPerPixel,
  // Core's default, the engine's too; the providers always pass the real rate from context (#510).
  sampleRate = DEFAULT_SAMPLE_RATE,
  duration,
  linkEndpoints,
  preview,
}: UseAnnotationDragHandlersOptions) {
  const snapPosition = useViewSnap(sampleRate, samplesPerPixel);
  const dragRef = React.useRef<DragState | null>(null);

  // Read through refs so the handlers keep their identity for the whole drag.
  const storeRef = React.useRef(store);
  storeRef.current = store;
  const previewRef = React.useRef(preview);
  previewRef.current = preview;

  /** End the drag without writing anything; clear its preview. */
  const abandon = React.useCallback(() => {
    if (!dragRef.current) return;
    dragRef.current = null;
    previewRef.current?.publish(null);
  }, []);

  // The drag follows its store (#867). A change made elsewhere is drawn at
  // once under the drag's moves (maintainer, 2026-11-24). When the dragged
  // annotation is removed (or the list cleared), or the provider is given
  // another store, or the component unmounts, the drag ends and writes nothing.
  React.useEffect(() => {
    if (!store) return;
    const unsubscribe = store.subscribe(() => {
      const drag = dragRef.current;
      if (!drag || drag.store !== store) return;
      if (!store.getAnnotations().some((a) => a.id === drag.draggedId)) {
        abandon();
        return;
      }
      const shown = previewRef.current;
      if (shown && shown.source.getSnapshot() !== null) {
        shown.publish(shownDuringDrag(drag) as AnnotationData[]);
      }
    });
    return () => {
      unsubscribe();
      abandon();
    };
  }, [store, abandon]);

  // A change of the tempo cancels the drag, as in <daw-editor>: the times the
  // edge is dragged over are other ones now.
  const arrangement = React.use(ArrangementContext);
  React.useEffect(() => {
    if (!arrangement || arrangement === BLOCKED) return;
    return arrangement.subscribe((change) => {
      const drag = dragRef.current;
      if (change?.type !== 'recompute' || !drag) return;
      abandon();
      if (previewRef.current) return;
      // A rule of the app that throws must not reach who sets the tempo.
      try {
        writeBack(drag);
      } catch (error) {
        console.warn('[waveform-playlist] A cancelled annotation drag was not taken back:', error);
      }
    });
  }, [arrangement, abandon]);

  // A drag that never ends (its component unmounts mid-drag) must not leave
  // its preview on screen.
  React.useEffect(() => abandon, [preview, abandon]);

  const onDragStart = React.useCallback((event: DragStartEvent) => {
    const data = event.operation.source?.data as
      | {
          annotationId: string;
          annotationIndex: number;
          edge: 'start' | 'end';
        }
      | undefined;

    const owner = storeRef.current;
    if (!owner || !data) {
      dragRef.current = null;
      return;
    }
    const annotation =
      data.annotationIndex === undefined ? undefined : owner.getAnnotations()[data.annotationIndex];
    if (annotation && isTickBasedAnnotation(annotation)) {
      // The React editor edits seconds; a tick-based annotation's seconds
      // are a cache of its ticks, so its edges are not dragged (#960).
      warnTickBased(annotation.id);
      dragRef.current = null;
      return;
    }
    dragRef.current = annotation
      ? {
          store: owner,
          before: new Map(),
          touched: new Map(),
          seen: new Map(),
          warned: false,
          draggedId: annotation.id,
          edge: data.edge,
          start: annotation.start,
          end: annotation.end,
        }
      : null;
  }, []);

  const onDragMove = React.useCallback(
    (event: DragMoveEvent) => {
      const drag = dragRef.current;
      if (!drag) return;
      if (drag.store !== storeRef.current) {
        abandon();
        return;
      }

      // The dragmove event is dispatched BEFORE position.current is updated (happens
      // in a microtask), so the snapshot's position.current is stale. Use event.to
      // (the pointer's current coordinates from the sensor) for the correct position.
      const currentX = event.to?.x ?? event.operation.position.current.x;
      const rawDeltaX = currentX - event.operation.position.initial.x;
      const timeDelta = (rawDeltaX * samplesPerPixel) / sampleRate;
      const pointerTime = drag.edge === 'start' ? drag.start + timeDelta : drag.end + timeDelta;
      const snapped = snapPosition ? snapPosition(pointerTime * sampleRate) / sampleRate : NaN;
      // An app's own snap function can answer anything.
      const newTime = Number.isFinite(snapped) ? snapped : pointerTime;

      // Each move runs over the store's current list with the drag's moves so
      // far on top: a neighbour the app moved during the drag stops the edge,
      // or is carried by it, from where it is now (maintainer's choice,
      // 2026-11-24), and #747 still holds with link endpoints on (an edge
      // dragged into a separated neighbour carries it along once they touch,
      // because the carried neighbour stays in `touched`). The dragged annotation is found
      // by id: an insert before it shifts its index.
      releaseAppMoved(drag);
      const base = shownDuringDrag(drag);
      const annotationIndex = base.findIndex((a) => a.id === drag.draggedId);
      if (annotationIndex < 0) {
        abandon();
        return;
      }
      if (rawDeltaX === 0) {
        // A pointer at its press moves nothing, also an edge that is off the
        // grid and only held; what the drag has moved goes back.
        if (drag.touched.size === 0) return;
        for (const change of boundsBefore(drag)) drag.touched.set(change.id, change);
      } else {
        // The boundary logic (linked endpoints, hard stops) is core's, shared with
        // dawcore's annotation track.
        const updated = updateAnnotationBoundaries({
          annotationIndex,
          newTime,
          isDraggingStart: drag.edge === 'start',
          annotations: base,
          duration,
          linkEndpoints,
        });
        updated.forEach((annotation, i) => {
          const was = base[i];
          if (
            drag.touched.has(annotation.id) ||
            was.start !== annotation.start ||
            was.end !== annotation.end
          ) {
            if (!drag.touched.has(annotation.id)) {
              drag.seen.set(annotation.id, { start: was.start, end: was.end });
              // The dragged annotation goes back to the drag's start, also when
              // the app moved it before the first move.
              const from = annotation.id === drag.draggedId ? drag : was;
              drag.before.set(annotation.id, { start: from.start, end: from.end });
            }
            drag.touched.set(annotation.id, {
              id: annotation.id,
              start: annotation.start,
              end: annotation.end,
            });
          }
        });
      }

      if (preview) {
        preview.publish(shownDuringDrag(drag) as AnnotationData[]);
      } else {
        const changes = touchedChanges(drag);
        if (writeDrag(drag, (current) => applyAnnotationBounds(current, changes))) {
          for (const change of changes) {
            drag.seen.set(change.id, { start: change.start, end: change.end });
          }
        }
      }
    },
    [samplesPerPixel, sampleRate, duration, linkEndpoints, preview, abandon, snapPosition]
  );

  const onDragEnd = React.useCallback(
    (event: DragEndEvent) => {
      const drag = dragRef.current;
      dragRef.current = null;
      if (!drag) return;
      if (drag.store !== storeRef.current) {
        preview?.publish(null);
        return;
      }

      if (!preview) {
        // The moves were written as they happened.
        if (event.canceled) writeBack(drag);
        return;
      }

      if (preview.source.getSnapshot() === null) return;
      if (event.canceled) {
        preview.publish(null);
        return;
      }
      // Committed and cleared in one synchronous render. dnd-kit calls this
      // inside `startTransition`, so a row of the app's own that keeps the
      // store's list in state would draw the cleared preview first, over the
      // old positions (#855). The built-in boxes read both with
      // `useSyncExternalStore` and draw them together with or without this.
      flushSync(() => {
        // Only what the drag moved, onto the list as it is now. When the
        // dragged annotation is gone, the release does nothing (#867).
        // The preview is cleared also when the app's rule throws.
        try {
          releaseAppMoved(drag);
          const changes = touchedChanges(drag);
          writeDrag(drag, (current) =>
            current.some((a) => a.id === drag.draggedId)
              ? applyAnnotationBounds(current, changes)
              : current
          );
        } finally {
          preview.publish(null);
        }
      });
    },
    [preview]
  );

  return {
    onDragStart,
    onDragMove,
    onDragEnd,
  };
}
