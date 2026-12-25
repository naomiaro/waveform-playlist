import {
  ANNOTATION_LINK_THRESHOLD_TICKS,
  annotationMinDurationTicks,
  isContextMenuClick,
  isPastDragThreshold,
  updateAnnotationBoundaries,
  isTickBasedAnnotation as isTickBased,
} from '@waveform-playlist/core';
import type {
  AnnotationData,
  AnnotationProblem,
  SnapTo,
  MeterEntry,
} from '@waveform-playlist/core';
import type { DawAnnotationTrackElement } from '../elements/daw-annotation-track';
import { edgeChangedIds, mergeBoundaryEdges, tickSpaceData } from '../annotations/boundary-merge';
import type { EdgeConverters, EdgeUnit } from '../annotations/boundary-merge';
import { trackOwner, warnRefusedWrite } from '../annotations/track-annotations';
import { listenForPress } from './press-listeners';
import { snapSecondsAt, snapTickAt } from './snap-position';
import { TouchHold, waitsForHold } from './touch-hold';

export interface AnnotationDragHost {
  effectiveSampleRate: number;
  _renderSpp: number;
  /** The time ruler's zoom, for `'smart'` in time mode. */
  samplesPerPixel: number;
  scaleMode: 'temporal' | 'beats';
  ticksPerPixel: number;
  snapTo: SnapTo;
  /** A finger holds before it drags an edge. */
  readonly touchOptimized: boolean;
  _meterEntries: readonly MeterEntry[];
  ppqn: number;
  _secondsToTicks(seconds: number): number;
  _ticksToSeconds(ticks: number): number;
  /** The conversions of tick-based annotations: the tempos that place the clips. */
  _annotationSecondsToTicks(seconds: number): number;
  _annotationTicksToSeconds(ticks: number): number;
  /** False while no tempo says where a tick is: a tick-based edge is not dragged. */
  readonly _hasAnnotationTempo: boolean;
  /** An edge drag on `track` ended: what it wrote is committed now (#1295). */
  _annotationDragEnded(track: DawAnnotationTrackElement): void;
}

/** A gesture's own record, changed as the pointer moves (not annotation state). */
interface DragState {
  track: DawAnnotationTrackElement;
  captureEl: HTMLElement;
  /** The listeners on `captureEl`: aborted when this drag ends. */
  listeners: AbortController;
  /** The hold a finger's drag waits for; null for any other press. */
  hold: TouchHold | null;
  /** Ends the track subscriptions (`onBeforeRemove`, `onIdsChanged`). */
  unsubscribe: () => void;
  pointerId: number;
  startClientX: number;
  moved: boolean;
  edge: 'start' | 'end';
  /** The dragged annotation's id (a rename cancels the drag). */
  annotationId: string;
  /** The store's list at drag start: one of its ids leaving or renamed ends the drag. */
  origin: readonly AnnotationData[];
  /** By id, the edges a cancel puts back (store units): those at drag start, or,
   *  for any annotation but the dragged one, those the page has given it since. */
  before: ReadonlyMap<string, AnnotationData>;
  /** By id, the annotations whose edges a write of this drag has moved, as its
   *  last write left them: an edge that differs now is one the page moved. */
  touched: ReadonlyMap<string, AnnotationData>;
  /** A refused write of this drag has warned: the drag warns once, not on every move. */
  warned: boolean;
  /** The dragged edge at drag start: its seconds, and its tick when the
   *  annotation was tick-based. */
  edgeStart: { seconds: number; tick: number | null };
}

/** True when `test` holds for an id of the store's list at drag start (the dragged id included). */
function inOrigin(drag: DragState, test: (id: string) => boolean): boolean {
  return drag.origin.some((a) => test(a.id));
}

/** The track's refusal warning, for the first refused write of `drag` only. */
function warnOncePerDrag(drag: DragState, problem: AnnotationProblem): void {
  if (drag.warned) return;
  drag.warned = true;
  warnRefusedWrite(problem);
}

/** The edge at drag start: its seconds, and its tick when the annotation is tick-based. */
function edgeAtStart(a: AnnotationData, edge: 'start' | 'end'): DragState['edgeStart'] {
  const tick = edge === 'start' ? a.startTick : a.endTick;
  return { seconds: a[edge], tick: isTickBased(a) ? (tick as number) : null };
}

/**
 * `a` with the edges it had in `was`, when it is still of that kind. With
 * `wrote`, the drag's last write of it, only the edges still as written there
 * (compared in ticks for a tick-based annotation): the page moved the others.
 */
function restoredEdges(
  a: AnnotationData,
  was: AnnotationData | undefined,
  wrote?: AnnotationData
): AnnotationData {
  if (!was || isTickBased(was) !== isTickBased(a)) return a;
  const edges = isTickBased(was)
    ? ([
        ['startTick', 'start'],
        ['endTick', 'end'],
      ] as const)
    : ([['start'], ['end']] as const);
  const keys = edges.filter(([unit]) => !wrote || a[unit] === wrote[unit]).flat();
  const differing = keys.filter((key) => a[key] !== was[key]);
  if (differing.length === 0) return a;
  return { ...a, ...Object.fromEntries(differing.map((key) => [key, was[key]])) };
}

/**
 * `list` with every edge the drag has moved where it was before. An edge of a
 * neighbour that the page moved since stays where the page put it, as in React;
 * the dragged annotation gets both its edges back.
 */
function putBack(drag: DragState, list: readonly AnnotationData[]): AnnotationData[] {
  return list.map((a) => {
    const wrote = drag.touched.get(a.id);
    if (wrote === undefined) return a;
    return restoredEdges(a, drag.before.get(a.id), a.id === drag.annotationId ? undefined : wrote);
  });
}

/** `drag.before` with what the page has moved or added since the drag's last write. */
function beforeWithPage(
  drag: DragState,
  current: readonly AnnotationData[]
): ReadonlyMap<string, AnnotationData> {
  const dragged = drag.before.get(drag.annotationId);
  return byId(putBack(drag, current).map((a) => (dragged && a.id === dragged.id ? dragged : a)));
}

function byId(list: readonly AnnotationData[]): ReadonlyMap<string, AnnotationData> {
  return new Map(list.map((a) => [a.id, a]));
}

/**
 * The drag with the ids a flush's re-keys gave its annotations (old → new, a swap
 * included), so a cancel after the rename puts the edges back on the same
 * annotations. (A drag-start id another annotation is renamed to cannot be left
 * unmapped: its own annotation left first, and `onBeforeRemove` cancelled then.)
 */
function rekeyed(drag: DragState, renamed: ReadonlyMap<string, string>): DragState {
  if (renamed.size === 0) return drag;
  const idOf = (id: string) => renamed.get(id) ?? id;
  const follow = (list: Iterable<AnnotationData>) =>
    [...list].map((a) => (renamed.has(a.id) ? { ...a, id: idOf(a.id) } : a));
  return {
    ...drag,
    annotationId: idOf(drag.annotationId),
    origin: follow(drag.origin),
    before: byId(follow(drag.before.values())),
    touched: byId(follow(drag.touched.values())),
  };
}

/**
 * Pointer interaction for annotation lanes: boundary drag, cancel-restores,
 * and a click on a box, which selects and plays its annotation. Every move is one write to the
 * track's store (#983): core boundary math over the store's current list,
 * merged into it by `mergeBoundaryEdges`, so a page's request during the
 * drag is kept and an annotation it added stops the edge (as in React).
 * Wired by <daw-editor> as the renderLanes pointerdown and click callbacks.
 */
export class AnnotationDragHandler {
  private _host: AnnotationDragHost;
  private _drag: DragState | null = null;
  /**
   * The last press was a drag of an edge: the click its release may give is
   * none, on the edge or, once a cancel gave the capture back, on the box.
   */
  private _pressDragged = false;
  private _committed: {
    of: readonly AnnotationData[];
    list: readonly AnnotationData[];
  } | null = null;
  private readonly _convert: EdgeConverters;

  constructor(host: AnnotationDragHost) {
    this._host = host;
    this._convert = {
      ticksToSeconds: (ticks) => this._host._annotationTicksToSeconds(ticks),
      secondsToTicks: (seconds) => this._host._annotationSecondsToTicks(seconds),
    };
  }

  onPointerDown = (e: PointerEvent, track: DawAnnotationTrackElement): void => {
    const target = e.target as HTMLElement;
    const boundary = target.closest('.annotation-boundary') as HTMLElement | null;
    const box = target.closest('.annotation-box') as HTMLElement | null;
    if (!box) return; // empty lane space — fall through to timeline seek
    // Boundary handles are only rendered when editable, but guard anyway.
    if (boundary !== null && !track.editable) return;
    // Only a primary pointer's main button presses, as on the timeline.
    if (!e.isPrimary || e.button !== 0) return;

    e.stopPropagation();
    e.preventDefault();
    // The default it prevents (text selection, native drag) also gives a
    // press no focus: a press on a box focuses it, as a click on an option
    // does (#723; the box is an option of the lane's listbox).
    box.focus({ preventScroll: true });
    this._pressDragged = false;
    // A press on the box itself is the browser's to judge (`onClick`).
    if (boundary === null) return;

    const annotationId = box.getAttribute('data-annotation-id') ?? '';
    // The store's list (flushed) at drag start: any annotation can be dragged.
    const origin = trackOwner(track).list();
    const index = origin.findIndex((a) => a.id === annotationId);
    if (index === -1) return;
    if (isTickBased(origin[index]) && !this._host._hasAnnotationTempo) return;
    const edge = boundary.getAttribute('data-edge') as 'start' | 'end';
    const captureEl = boundary;

    // A press while another drag is in progress (a second touch) replaces
    // it: its listeners go, as they did when the same element was pressed.
    if (this._drag) this._teardown();
    const drag: DragState = {
      track,
      captureEl,
      listeners: new AbortController(),
      hold: null,
      unsubscribe: () => {},
      pointerId: e.pointerId,
      startClientX: e.clientX,
      moved: false,
      edge,
      annotationId,
      origin,
      before: byId(origin),
      touched: new Map(),
      warned: false,
      edgeStart: edgeAtStart(origin[index], edge),
    };
    drag.unsubscribe = this._watchIds(drag);
    this._drag = drag;
    if (waitsForHold(this._host, e)) {
      drag.hold = new TouchHold(e, captureEl, {
        axis: 'x',
        onHeld: () => {
          drag.moved = true;
        },
        onLeft: () => this._teardown(),
      });
    }

    try {
      captureEl.setPointerCapture(e.pointerId);
    } catch {
      // Fabricated pointerIds (tests) or detached elements — capture is best-effort.
    }
    const { signal } = drag.listeners;
    const listeners = {
      onMove: this._onPointerMove,
      onUp: this._onPointerUp,
      onCancel: this._onPointerCancel,
    };
    listenForPress(captureEl, e.pointerId, listeners, signal);
  };

  /**
   * A click on a box selects and plays its annotation. The browser decides
   * what a click is, as it does for React's box: a press and a release of the
   * main button on the same box, wherever the pointer went between them. The
   * edges lie over the box, so a press and a release on one is a click on it
   * too (#1111), as in React; a drag of an edge is none.
   */
  onClick = (e: MouseEvent, track: DawAnnotationTrackElement): void => {
    const target = e.target as HTMLElement;
    const id = target.closest<HTMLElement>('.annotation-box')?.dataset.annotationId;
    if (id === undefined) return;
    // A click with no pointer (assistive technology, `click()`) ends no drag.
    if (this._pressDragged && (e as PointerEvent).pointerType !== '') return;
    if (isContextMenuClick(e)) return;
    if (track.annotations.some((a) => a.id === id)) track._selectAndPlay(id);
  };

  /**
   * The drag is cancelled, every touched edge put back first, when an
   * annotation of the store's list at drag start leaves the track (removed or moved away:
   * synchronously, before the commit) or is renamed (after the
   * flush that renamed it: the edges go back on the renamed annotations).
   * Returns the unsubscribe.
   */
  private _watchIds(drag: DragState): () => void {
    const owner = trackOwner(drag.track);
    const offRemove = owner.onBeforeRemove((ids) => {
      if (this._drag === drag && inOrigin(drag, (id) => ids.has(id))) {
        this._restoreAndTeardown(drag);
      }
    });
    const offIds = owner.onIdsChanged((change) => {
      const changed = (id: string) => change.renamed.has(id) || change.removed.has(id);
      if (this._drag === drag && inOrigin(drag, changed)) {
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
    if (!drag || e.pointerId !== drag.pointerId || drag.hold?.keepsStill(e)) return;
    // Flush first: a removal or rename the page made since the last move
    // cancels the drag here, and then this move must not be written.
    trackOwner(drag.track).list();
    if (this._drag !== drag) return;
    const deltaPx = e.clientX - drag.startClientX;
    if (isPastDragThreshold(deltaPx)) drag.moved = true;
    if (!drag.moved) return;
    if (deltaPx === 0) {
      // A pointer at its press moves nothing, also an edge that is off the
      // grid and only held; what the drag has moved goes back.
      if (drag.touched.size > 0) this._restore(drag);
      return;
    }

    this._move(drag, drag.edge, deltaPx);
  };

  /**
   * One store write of a move: the core's boundary math over the store's
   * list as it is now (the drag's earlier moves included), so an annotation
   * the page added or moved during the drag stops the edge, or is carried by
   * it with linked endpoints, from where it is now (as in React). The dragged
   * edge's new time is counted from its time at drag start, so moves do not
   * compound. The unit is the dragged annotation's kind now (a list is one
   * kind, #960), and a result over it follows the rules of a list.
   */
  private _move(drag: DragState, edge: 'start' | 'end', deltaPx: number): void {
    const convert = this._convert;
    const { before: beforeMove, touched: touchedBefore } = drag;
    const problem = trackOwner(drag.track).write(
      (current) => {
        const index = current.findIndex((a) => a.id === drag.annotationId);
        if (index === -1) return current;
        const unit: EdgeUnit = isTickBased(current[index]) ? 'ticks' : 'seconds';
        const base = unit === 'ticks' ? current.map(tickSpaceData) : current;
        const results =
          unit === 'ticks'
            ? this._tickResults(drag, edge, base, index, deltaPx)
            : this._secondsResults(drag, edge, base, index, deltaPx);
        const before = beforeWithPage(drag, current);
        const next = mergeBoundaryEdges({
          current,
          base,
          results,
          draggedId: drag.annotationId,
          draggedEdge: edge,
          unit,
          convert,
          origin: [...before.values()],
        });
        const moved = new Set([...touchedBefore.keys(), ...edgeChangedIds(base, results)]);
        // Now, not after the write: a listener of it may cancel the drag.
        drag.before = before;
        drag.touched = byId(next.filter((a) => moved.has(a.id)));
        return next;
      },
      (refused) => warnOncePerDrag(drag, refused)
    );
    // Only a write that landed moved anything: a refused one leaves the
    // annotations, and so what the cancel puts back, as they were.
    if (problem) {
      drag.before = beforeMove;
      drag.touched = touchedBefore;
    }
  }

  /** Core boundary math in tick space over `base` (the current list's ticks). */
  private _tickResults(
    drag: DragState,
    edge: 'start' | 'end',
    base: readonly AnnotationData[],
    index: number,
    deltaPx: number
  ): AnnotationData[] {
    const startTick = drag.edgeStart.tick ?? this._convert.secondsToTicks(drag.edgeStart.seconds);
    // px → tick delta: beats mode is tick-linear; temporal mode converts
    // through seconds at the edge's local tempo.
    const deltaTicks =
      this._host.scaleMode === 'beats'
        ? deltaPx * this._host.ticksPerPixel
        : this._convert.secondsToTicks(
            this._convert.ticksToSeconds(startTick) +
              (deltaPx * this._host._renderSpp) / this._host.effectiveSampleRate
          ) - startTick;
    // Snapped in both modes; a time value snaps the edge's time and converts
    // it back (the boundary merge then works in whole ticks).
    const newTick = snapTickAt(this._host, startTick + deltaTicks, this._convert);
    return updateAnnotationBoundaries(
      {
        annotationIndex: index,
        newTime: newTick,
        isDraggingStart: edge === 'start',
        annotations: [...base],
        // The timeline has no end (#851).
        duration: Infinity,
        linkEndpoints: drag.track.linkEndpoints,
      },
      {
        linkThreshold: ANNOTATION_LINK_THRESHOLD_TICKS,
        minDuration: annotationMinDurationTicks(this._host.ppqn),
        // Ticks have no limit of their own: the store judges their seconds (#1141).
        endLimit: Infinity,
      }
    );
  }

  /** Core boundary math in seconds over `base` (the current list). */
  private _secondsResults(
    drag: DragState,
    edge: 'start' | 'end',
    base: readonly AnnotationData[],
    index: number,
    deltaPx: number
  ): AnnotationData[] {
    const deltaSeconds = (deltaPx * this._host._renderSpp) / this._host.effectiveSampleRate;
    return updateAnnotationBoundaries({
      annotationIndex: index,
      newTime: snapSecondsAt(this._host, drag.edgeStart.seconds + deltaSeconds),
      isDraggingStart: edge === 'start',
      annotations: [...base],
      duration: Infinity,
      linkEndpoints: drag.track.linkEndpoints,
    });
  }

  /**
   * The one write of a cancel, or of a pointer back at its press: every touched annotation gets the edges it had
   * before the drag moved them (`putBack`; an annotation whose kind the page
   * changed during the drag keeps its own). A list that would break a rule (an
   * annotation the page added where an edge was) writes nothing and warns
   * (#960).
   */
  private _restore(drag: DragState): void {
    const { before, touched } = drag;
    const problem = trackOwner(drag.track).write(
      (current) => {
        const next = putBack(drag, current);
        // The drag may go on: what the page changes from here is the page's.
        drag.before = beforeWithPage(drag, current);
        drag.touched = byId(next.filter((a) => touched.has(a.id)));
        return next.some((a, i) => a !== current[i]) ? next : current;
      },
      (refused) => warnOncePerDrag(drag, refused)
    );
    if (problem) {
      drag.before = before;
      drag.touched = touched;
    }
  }

  _onPointerUp = (e: PointerEvent): void => {
    const drag = this._drag;
    if (!drag || e.pointerId !== drag.pointerId) return;
    this._teardown();
  };

  _onPointerCancel = (e: PointerEvent): void => {
    const drag = this._drag;
    if (!drag || e.pointerId !== drag.pointerId) return;
    this._restoreAndTeardown(drag);
  };

  /** True from pointerdown on an edge until the drag ends or is cancelled. */
  get isActive(): boolean {
    return this._drag !== null;
  }

  /** True once the press is a drag: the pointer has moved past core's
   *  `DRAG_THRESHOLD` (a press that has not is no drag, #848), or the finger
   *  has held (`touch-optimized`; the edge stays until it is past the threshold). */
  get isDragging(): boolean {
    return this._drag?.moved ?? false;
  }

  /**
   * `list`, the annotations of `track`, without the moves of an edge drag that
   * may still be cancelled: what the playing mark reads, since a drag counts
   * from its release. `list` itself when there are none.
   */
  committed(track: unknown, list: readonly AnnotationData[]): readonly AnnotationData[] {
    const drag = this._drag;
    if (drag === null || drag.track !== track || drag.touched.size === 0) return list;
    // One object per list of the drag: the frames of a play ask with the same one.
    if (this._committed?.of !== list) this._committed = { of: list, list: putBack(drag, list) };
    return this._committed.list;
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
   * every touched annotation (`_restore`). The drag ends first,
   * so a flush inside the write cannot cancel it a second time.
   */
  private _restoreAndTeardown(drag: DragState): void {
    const restore = drag.touched.size > 0;
    this._teardown();
    if (restore) this._restore(drag);
  }

  private _dropListeners(drag: DragState): void {
    drag.listeners.abort();
    drag.hold?.end();
    drag.unsubscribe();
  }

  private _teardown(): void {
    const drag = this._drag;
    if (!drag) return;
    // Listeners first: releasing the capture fires lostpointercapture.
    this._dropListeners(drag);
    this._pressDragged = drag.moved;
    this._drag = null;
    try {
      drag.captureEl.releasePointerCapture(drag.pointerId);
    } catch {
      // Already released or never captured.
    }
    this._committed = null;
    this._host._annotationDragEnded(drag.track);
  }
}
