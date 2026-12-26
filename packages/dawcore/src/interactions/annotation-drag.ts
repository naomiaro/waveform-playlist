import {
  annotationsBeforeEdgeDrag,
  annotationsDuringEdgeDrag,
  isContextMenuClick,
  isPastDragThreshold,
  moveAnnotationEdgeDrag,
  startAnnotationEdgeDrag,
  storedAnnotationEdgeDrag,
} from '@waveform-playlist/core';
import type {
  AnnotationData,
  AnnotationEdge,
  AnnotationEdgeDrag,
  AnnotationEdgeDragMove,
  AnnotationProblem,
  AnnotationTempo,
  SnapTo,
  MeterEntry,
} from '@waveform-playlist/core';
import type { DawAnnotationTrackElement } from '../elements/daw-annotation-track';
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
  /** The store's list at drag start: one of its ids leaving or renamed ends the drag. */
  origin: readonly AnnotationData[];
  /** Core's record of the drag: the dragged edge, what it has moved, what a cancel puts back. */
  edges: AnnotationEdgeDrag;
  /** A refused write of this drag has warned: the drag warns once, not on every move. */
  warned: boolean;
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
    origin: follow(drag.origin),
    edges: {
      ...drag.edges,
      id: idOf(drag.edges.id),
      before: byId(follow(drag.edges.before.values())),
      touched: byId(follow(drag.edges.touched.values())),
      seen: byId(follow(drag.edges.seen.values())),
    },
  };
}

/**
 * Pointer interaction for annotation lanes: boundary drag, cancel-restores,
 * and a click on a box, which selects and plays its annotation. Every move is one write to the
 * track's store (#983), by core's rule of an edge drag (`moveAnnotationEdgeDrag`),
 * which React follows too: a page's change to another annotation is kept and
 * one it added stops the edge; a change to the dragged one's times ends the drag.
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
  private readonly _tempo: AnnotationTempo;

  constructor(host: AnnotationDragHost) {
    this._host = host;
    this._tempo = {
      get ppqn() {
        return host.ppqn;
      },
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
    const edge = boundary.getAttribute('data-edge') as AnnotationEdge;
    const edges = startAnnotationEdgeDrag(origin, annotationId, edge);
    if (!edges) return;
    if (edges.from.tick !== null && !this._host._hasAnnotationTempo) return;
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
      origin,
      edges,
      warned: false,
    };
    drag.unsubscribe = this._watchList(drag);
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
   * It ends, and writes nothing, when anything but the drag changes the times
   * of the dragged annotation (#1099): the list stays as it was written.
   * Returns the unsubscribe.
   */
  private _watchList(drag: DragState): () => void {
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
    const offEdited = owner.onEdited((list) => {
      if (this._drag !== drag) return;
      if (annotationsDuringEdgeDrag(drag.edges, list) === null) this._teardown();
    });
    return () => {
      offRemove();
      offIds();
      offEdited();
    };
  }

  /** Non-private (underscore convention) so tests can drive moves directly. */
  _onPointerMove = (e: PointerEvent): void => {
    const drag = this._drag;
    if (!drag || e.pointerId !== drag.pointerId || drag.hold?.keepsStill(e)) return;
    // Flush first: a removal or rename the page made since the last move
    // cancels the drag here, and new times it set end it: this move must not be written then.
    trackOwner(drag.track).list();
    if (this._drag !== drag) return;
    const deltaPx = e.clientX - drag.startClientX;
    if (isPastDragThreshold(deltaPx)) drag.moved = true;
    if (!drag.moved) return;
    if (deltaPx === 0) {
      // A pointer at its press moves nothing, also an edge that is off the
      // grid and only held; what the drag has moved goes back.
      if (drag.edges.touched.size > 0) this._restore(drag);
      return;
    }

    this._move(drag, deltaPx);
  };

  /**
   * One store write of a move (core's `moveAnnotationEdgeDrag`, over the store's
   * list as it is then). The record is set inside the write, not after it: a
   * listener of the write may cancel the drag, or ask for the list without its
   * moves (`committed`).
   */
  private _move(drag: DragState, deltaPx: number): void {
    const host = this._host;
    const { edges } = drag;
    const move: AnnotationEdgeDragMove = {
      by: {
        seconds: (deltaPx * host._renderSpp) / host.effectiveSampleRate,
        // Beats mode is even in ticks; time mode goes through the seconds.
        ticks: host.scaleMode === 'beats' ? deltaPx * host.ticksPerPixel : undefined,
      },
      tempo: this._tempo,
      // Snapped in both modes. The timeline has no end (#851): no `duration`.
      snap: {
        seconds: (at) => snapSecondsAt(host, at),
        tick: (at) => snapTickAt(host, at, this._tempo),
      },
      linkEndpoints: drag.track.linkEndpoints,
    };
    const problem = trackOwner(drag.track).write(
      (current) => {
        // The write's own flush can land a set of the page that ends the drag.
        const moved = this._drag === drag ? moveAnnotationEdgeDrag(edges, current, move) : null;
        if (!moved) return current;
        drag.edges = storedAnnotationEdgeDrag(moved.drag, moved.list);
        return moved.list;
      },
      (refused) => warnOncePerDrag(drag, refused)
    );
    // Only a write that landed moved anything: a refused one leaves the
    // annotations, and so what the cancel puts back, as they were.
    if (problem) drag.edges = edges;
  }

  /**
   * The one write of a cancel, or of a pointer back at its press: every
   * annotation the drag moved gets the edges it had before
   * (`annotationsBeforeEdgeDrag`). A list that would break a rule (an
   * annotation the page added where an edge was) writes nothing and warns
   * (#960).
   */
  private _restore(drag: DragState): void {
    const { edges } = drag;
    const problem = trackOwner(drag.track).write(
      (current) => {
        const back = moveAnnotationEdgeDrag(edges, current, {
          by: { seconds: 0 },
          tempo: this._tempo,
          linkEndpoints: drag.track.linkEndpoints,
        });
        if (!back) return current;
        // The drag may go on from here.
        drag.edges = storedAnnotationEdgeDrag(back.drag, back.list);
        return back.list;
      },
      (refused) => warnOncePerDrag(drag, refused)
    );
    if (problem) drag.edges = edges;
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
    if (drag === null || drag.track !== track || drag.edges.touched.size === 0) return list;
    // One object per list of the drag: the frames of a play ask with the same one.
    if (this._committed?.of !== list) {
      this._committed = { of: list, list: annotationsBeforeEdgeDrag(drag.edges, list) };
    }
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
    const restore = drag.edges.touched.size > 0;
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
