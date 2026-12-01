import {
  ANNOTATION_LINK_THRESHOLD_TICKS,
  annotationMinDurationTicks,
  snapTickToGrid,
  updateAnnotationBoundaries,
} from '@waveform-playlist/core';
import type { AnnotationData, SnapTo, MeterEntry } from '@waveform-playlist/core';
import type { DawAnnotationTrackElement } from '../elements/daw-annotation-track';
import {
  edgeChangedIds,
  isTickBased,
  mergeBoundaryEdges,
  tickSpaceData,
} from '../annotations/boundary-merge';
import type { EdgeConverters, EdgeUnit } from '../annotations/boundary-merge';
import { trackOwner } from '../annotations/track-annotations';
import { DRAG_THRESHOLD } from './constants';

export interface AnnotationDragHost {
  effectiveSampleRate: number;
  _renderSpp: number;
  _annotationClampDuration: number;
  seekTo(time: number): void;
  scaleMode: string;
  ticksPerPixel: number;
  snapTo: SnapTo;
  _meterEntries: MeterEntry[];
  ppqn: number;
  _secondsToTicks(seconds: number): number;
  _ticksToSeconds(ticks: number): number;
}

/** A gesture's own record, changed as the pointer moves (not annotation state). */
interface DragState {
  track: DawAnnotationTrackElement;
  captureEl: HTMLElement;
  /** The listeners on `captureEl`: aborted when this drag ends. */
  listeners: AbortController;
  /** Ends the track subscriptions (`onBeforeRemove`, `onIdsChanged`). */
  unsubscribe: () => void;
  pointerId: number;
  startClientX: number;
  moved: boolean;
  /** Boundary drag only (null = box click candidate). */
  edge: 'start' | 'end' | null;
  /** The dragged annotation's id (a rename cancels the drag, decision 9). */
  annotationId: string;
  /** 'ticks' when the dragged annotation is tick-based; 'seconds' otherwise. */
  mode: EdgeUnit;
  /** The boundary math's input at drag start, in `mode` units (tick space
   *  for 'ticks', see tickSpaceData). A gesture's saved start, not an owner. */
  snapshot: readonly AnnotationData[];
  /** The store's list at drag start (store units): edges put back from here. */
  origin: readonly AnnotationData[];
  /** The ids whose edges this drag has moved: each move and the cancel write them. */
  touched: ReadonlySet<string>;
  /** Edge time at drag start (boundary drags). Ticks in 'ticks' mode,
   * seconds in 'seconds' mode. */
  edgeTime: number;
}

/** True when `test` holds for an id of the drag's snapshot (touched and dragged ids included). */
function inSnapshot(drag: DragState, test: (id: string) => boolean): boolean {
  return drag.snapshot.some((a) => test(a.id));
}

/**
 * The drag with the ids a flush's re-keys gave its annotations (old → new, a swap
 * included), so a cancel after the rename puts the edges back on the same
 * annotations. (A snapshot id another annotation is renamed to cannot be left
 * unmapped: its own annotation left first, and `onBeforeRemove` cancelled then.)
 */
function rekeyed(drag: DragState, renamed: ReadonlyMap<string, string>): DragState {
  if (renamed.size === 0) return drag;
  const idOf = (id: string) => renamed.get(id) ?? id;
  const follow = (list: readonly AnnotationData[]) =>
    list.map((a) => (renamed.has(a.id) ? { ...a, id: idOf(a.id) } : a));
  return {
    ...drag,
    annotationId: idOf(drag.annotationId),
    snapshot: follow(drag.snapshot),
    origin: follow(drag.origin),
    touched: new Set([...drag.touched].map(idOf)),
  };
}

/**
 * Pointer interaction for annotation lanes: boundary drag, box
 * click-to-select+seek, cancel-restores. Every move is one write to the
 * track's store (#983): core boundary math over the drag-start snapshot,
 * merged into the store's current list by `mergeBoundaryEdges`, so a page's
 * request during the drag is kept. Wired by <daw-editor> as the renderLanes
 * pointerdown callback.
 */
export class AnnotationDragHandler {
  private _host: AnnotationDragHost;
  private _drag: DragState | null = null;
  private readonly _convert: EdgeConverters;

  constructor(host: AnnotationDragHost) {
    this._host = host;
    this._convert = {
      ticksToSeconds: (ticks) => this._host._ticksToSeconds(ticks),
      secondsToTicks: (seconds) => this._host._secondsToTicks(seconds),
    };
  }

  onPointerDown = (e: PointerEvent, track: DawAnnotationTrackElement): void => {
    const target = e.target as HTMLElement;
    const boundary = target.closest('.annotation-boundary') as HTMLElement | null;
    const box = target.closest('.annotation-box') as HTMLElement | null;
    if (!box) return; // empty lane space — fall through to timeline seek
    // Boundary handles are only rendered when editable, but guard anyway.
    if (boundary !== null && !track.editable) return;

    e.stopPropagation();
    e.preventDefault();

    const annotationId = box.getAttribute('data-annotation-id') ?? '';
    // The store's list (flushed) at drag start: any annotation can be dragged.
    const origin = trackOwner(track).list();
    const index = origin.findIndex((a) => a.id === annotationId);
    if (index === -1) return;
    const mode: EdgeUnit = isTickBased(origin[index]) ? 'ticks' : 'seconds';
    const snapshot = mode === 'ticks' ? origin.map((a) => tickSpaceData(a, this._convert)) : origin;
    const edge = boundary ? (boundary.getAttribute('data-edge') as 'start' | 'end') : null;
    const captureEl = boundary ?? box;

    // A press while another drag is in progress (a second touch) replaces
    // it: its listeners go, as they did when the same element was pressed.
    if (this._drag) this._dropListeners(this._drag);
    const drag: DragState = {
      track,
      captureEl,
      listeners: new AbortController(),
      unsubscribe: () => {},
      pointerId: e.pointerId,
      startClientX: e.clientX,
      moved: false,
      edge,
      annotationId,
      mode,
      snapshot,
      origin,
      touched: new Set(),
      // edgeTime holds ticks in 'ticks' mode, seconds in 'seconds' mode.
      edgeTime: edge === 'start' ? snapshot[index].start : snapshot[index].end,
    };
    drag.unsubscribe = this._watchIds(drag);
    this._drag = drag;

    try {
      captureEl.setPointerCapture(e.pointerId);
    } catch {
      // Fabricated pointerIds (tests) or detached elements — capture is best-effort.
    }
    const { signal } = drag.listeners;
    captureEl.addEventListener('pointermove', this._onPointerMove as EventListener, { signal });
    captureEl.addEventListener('pointerup', this._onPointerUp as EventListener, { signal });
    captureEl.addEventListener('pointercancel', this._onPointerCancel as EventListener, { signal });
  };

  /**
   * Decision 9: the drag is cancelled, every touched edge put back first,
   * when an annotation of its snapshot leaves the track (removed or moved
   * away: synchronously, before the commit, R7) or is renamed (after the
   * flush that renamed it: the edges go back on the renamed annotations).
   * Returns the unsubscribe.
   */
  private _watchIds(drag: DragState): () => void {
    const owner = trackOwner(drag.track);
    const offRemove = owner.onBeforeRemove((ids) => {
      if (this._drag === drag && inSnapshot(drag, (id) => ids.has(id))) {
        this._restoreAndTeardown(drag);
      }
    });
    const offIds = owner.onIdsChanged((change) => {
      const changed = (id: string) => change.renamed.has(id) || change.removed.has(id);
      if (this._drag === drag && inSnapshot(drag, changed)) {
        this._restoreAndTeardown(rekeyed(drag, change.renamed));
      }
    });
    return () => {
      offRemove();
      offIds();
    };
  }

  /** Non-private (underscore convention) so tests can drive moves directly. */
  _onPointerMove = (e: PointerEvent): void => {
    const drag = this._drag;
    if (!drag || e.pointerId !== drag.pointerId) return;
    // Flush first: a removal or rename the page made since the last move
    // cancels the drag here, and then this move must not be written.
    trackOwner(drag.track).list();
    if (this._drag !== drag) return;
    const deltaPx = e.clientX - drag.startClientX;
    if (Math.abs(deltaPx) >= DRAG_THRESHOLD) drag.moved = true;
    if (drag.edge === null || !drag.moved) return;

    const index = drag.snapshot.findIndex((a) => a.id === drag.annotationId);
    if (index === -1) return;
    // Computed from the drag-start snapshot each move — cumulative deltas
    // against live state would compound the link/collision adjustments.
    const results =
      drag.mode === 'ticks'
        ? this._tickResults(drag, drag.edge, index, deltaPx)
        : this._secondsResults(drag, drag.edge, index, deltaPx);
    drag.touched = new Set([...drag.touched, ...edgeChangedIds(drag.snapshot, results)]);
    this._write(drag, results);
  };

  /** Core boundary math in tick space. */
  private _tickResults(
    drag: DragState,
    edge: 'start' | 'end',
    index: number,
    deltaPx: number
  ): AnnotationData[] {
    // px → tick delta: beats mode is tick-linear; temporal mode converts
    // through seconds at the edge's local tempo.
    const deltaTicks =
      this._host.scaleMode === 'beats'
        ? deltaPx * this._host.ticksPerPixel
        : this._host._secondsToTicks(
            this._host._ticksToSeconds(drag.edgeTime) +
              (deltaPx * this._host._renderSpp) / this._host.effectiveSampleRate
          ) - drag.edgeTime;
    let newTick = drag.edgeTime + deltaTicks;
    if (this._host.scaleMode === 'beats' && this._host.snapTo !== 'off') {
      newTick = snapTickToGrid(
        newTick,
        this._host.snapTo,
        this._host._meterEntries,
        this._host.ppqn
      );
    }
    const clamp = this._host._annotationClampDuration;
    return updateAnnotationBoundaries(
      {
        annotationIndex: index,
        newTime: newTick,
        isDraggingStart: edge === 'start',
        annotations: drag.snapshot,
        duration: clamp === Infinity ? Infinity : this._host._secondsToTicks(clamp),
        linkEndpoints: drag.track.linkEndpoints,
      },
      {
        linkThreshold: ANNOTATION_LINK_THRESHOLD_TICKS,
        minDuration: annotationMinDurationTicks(this._host.ppqn),
      }
    );
  }

  /** Core boundary math in seconds. */
  private _secondsResults(
    drag: DragState,
    edge: 'start' | 'end',
    index: number,
    deltaPx: number
  ): AnnotationData[] {
    const deltaSeconds = (deltaPx * this._host._renderSpp) / this._host.effectiveSampleRate;
    return updateAnnotationBoundaries({
      annotationIndex: index,
      newTime: drag.edgeTime + deltaSeconds,
      isDraggingStart: edge === 'start',
      annotations: drag.snapshot,
      duration: this._host._annotationClampDuration,
      linkEndpoints: drag.track.linkEndpoints,
    });
  }

  /**
   * One store write merging `results` (in the drag's unit) into the current
   * list: the edges of the dragged annotation and of every touched one; the
   * rest of the store is kept. The write flushes first; its callback reads
   * only `current`.
   */
  private _write(drag: DragState, results: readonly AnnotationData[]): void {
    const { track, snapshot, touched, origin, annotationId, edge, mode } = drag;
    if (edge === null) return;
    const maxSeconds = this._host._annotationClampDuration;
    const convert = this._convert;
    trackOwner(track).write((current) =>
      mergeBoundaryEdges({
        current,
        snapshot,
        results,
        touched,
        draggedId: annotationId,
        draggedEdge: edge,
        unit: mode,
        convert,
        maxSeconds,
        origin,
      })
    );
  }

  _onPointerUp = (e: PointerEvent): void => {
    const drag = this._drag;
    if (!drag || e.pointerId !== drag.pointerId) return;
    if (!drag.moved && drag.edge === null) {
      // Click: select + seek to the annotation start.
      const data = drag.track.annotations.find((a) => a.id === drag.annotationId);
      if (data) {
        drag.track.activeAnnotationId = drag.annotationId;
        this._host.seekTo(data.start);
      }
    }
    this._teardown();
  };

  _onPointerCancel = (e: PointerEvent): void => {
    const drag = this._drag;
    if (!drag || e.pointerId !== drag.pointerId) return;
    this._restoreAndTeardown(drag);
  };

  /** True from pointerdown on an annotation until the drag ends or is cancelled. */
  get isActive(): boolean {
    return this._drag !== null;
  }

  /** True once the pointer has moved at least `DRAG_THRESHOLD` px (an edge
   *  drag, or a box press that moved): a press that has not moved (a click on
   *  the box) is not a drag (#848). */
  get isDragging(): boolean {
    return this._drag?.moved ?? false;
  }

  /** Cancel the drag in progress (Escape, editor disconnect): the boundaries
   *  go back to where they were when it began (#848). */
  cancel(): void {
    if (this._drag) this._restoreAndTeardown(this._drag);
  }

  /** Cancel the drag in progress when it is on `track` (the track left the
   *  editor): its edges go back, and no later move writes that track. */
  cancelOn(track: DawAnnotationTrackElement): void {
    if (this._drag?.track === track) this._restoreAndTeardown(this._drag);
  }

  /**
   * A cancelled drag must not commit: one write puts back the edge fields of
   * every touched annotation (the snapshot itself as the results, `origin`
   * as the values). The drag ends first, so a flush inside the write cannot
   * cancel it a second time.
   */
  private _restoreAndTeardown(drag: DragState): void {
    const restore = drag.touched.size > 0;
    this._teardown();
    if (restore) this._write(drag, drag.snapshot);
  }

  private _dropListeners(drag: DragState): void {
    drag.listeners.abort();
    drag.unsubscribe();
  }

  private _teardown(): void {
    const drag = this._drag;
    if (!drag) return;
    try {
      drag.captureEl.releasePointerCapture(drag.pointerId);
    } catch {
      // Already released or never captured.
    }
    this._dropListeners(drag);
    this._drag = null;
  }
}
