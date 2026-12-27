import {
  annotationsBeforeEdgeDrag,
  annotationsDuringEdgeDrag,
  isContextMenuClick,
  isElementShown,
  isPastDragThreshold,
  moveAnnotationEdgeDrag,
  renamedAnnotationEdgeDrag,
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
import { listProblem } from '../annotations/track-patch';
import { watchZoom, type ZoomHost } from './drag-watch';
import { listenForPress } from './press-listeners';
import { isSnapping, snapSecondsAt, tickSnapOf } from './snap-position';
import { TouchHold, waitsForHold } from './touch-hold';

export interface AnnotationDragHost extends ZoomHost {
  effectiveSampleRate: number;
  /** The time ruler's zoom, for `'smart'` in time mode. */
  samplesPerPixel: number;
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
  /** Ends what `_watchList` began. */
  unsubscribe: () => void;
  pointerId: number;
  startClientX: number;
  moved: boolean;
  /** Whether the zoom is another than when the press became a drag. */
  isZoomed: () => boolean;
  /** Core's record of the drag: the dragged edge, what it has moved, what a cancel puts back. */
  edges: AnnotationEdgeDrag;
  /** A refused write of this drag has warned: the drag warns once, not on every move. */
  warned: boolean;
}

/** The track's refusal warning, for the first refused write of `drag` only. */
function warnOncePerDrag(drag: DragState, problem: AnnotationProblem): void {
  if (drag.warned) return;
  drag.warned = true;
  warnRefusedWrite(problem);
}

/**
 * The page's change `next` of `from` (`held`, the store's list, without the drag's
 * moves), with those moves on top, and the drag after it: as React draws a preview over
 * its store. An edge the page changed is the page's, now or earlier in the drag. The
 * moves do not fit any more (the page put something under them): `next` alone, and the
 * drag goes on from there at the next move.
 */
function ontoChange(
  edges: AnnotationEdgeDrag,
  held: readonly AnnotationData[],
  from: readonly AnnotationData[],
  next: readonly AnnotationData[],
  renamed: ReadonlyMap<string, string>
): { list: readonly AnnotationData[]; drag: AnnotationEdgeDrag } {
  // The drag as if it had only been shown: `from` is what it last read.
  const asShown: AnnotationEdgeDrag = {
    ...edges,
    before: refreshed(edges.before, from),
    touched: refreshed(edges.touched, held),
    seen: refreshed(edges.seen, from),
  };
  const shown = renamedAnnotationEdgeDrag(asShown, renamed);
  const list = annotationsDuringEdgeDrag(shown, next);
  if (list === null || listProblem(list)) return { list: next, drag: shown };
  const drag = {
    ...shown,
    before: refreshed(shown.before, annotationsBeforeEdgeDrag(shown, next)),
    touched: refreshed(shown.touched, list),
    seen: refreshed(shown.seen, list),
  };
  return { list, drag };
}

/** `record` as `list` has its annotations. One that left the list keeps what the record
 *  has: put back in the same place, the drag carries it still. */
function refreshed(
  record: ReadonlyMap<string, AnnotationData>,
  list: readonly AnnotationData[]
): ReadonlyMap<string, AnnotationData> {
  const now = new Map(list.map((a) => [a.id, a]));
  return new Map([...record].map(([id, a]) => [id, now.get(id) ?? a]));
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
    const list = trackOwner(track).list();
    const edge = boundary.getAttribute('data-edge') as AnnotationEdge;
    const edges = startAnnotationEdgeDrag(list, annotationId, edge);
    if (!edges) return;
    if (edges.from.tick !== null && !this._host._hasAnnotationTempo) {
      console.warn(
        '[dawcore] daw-annotation-track: annotation "' +
          annotationId +
          '" is tick-based, and the editor has no engine to say where its ticks are' +
          ' — its edge is not dragged'
      );
      return;
    }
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
      isZoomed: () => false,
      edges,
      warned: false,
    };
    drag.unsubscribe = this._watchList(drag);
    this._drag = drag;
    if (waitsForHold(this._host, e)) {
      drag.hold = new TouchHold(e, captureEl, {
        axis: 'x',
        onHeld: () => this._becomesDrag(drag),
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
   * What the track tells the drag. The dragged annotation leaves (removed or
   * moved away: told before the commit), is renamed (told after the flush) or
   * gets other times by anything but the drag (#1099): the drag ends, and what
   * it moved goes back, but for the edges written since. Any other annotation
   * only: the drag goes on, without one that left, and with the new id of a
   * renamed one. Returns the unsubscribe.
   */
  private _watchList(drag: DragState): () => void {
    const owner = trackOwner(drag.track);
    const offRemove = owner.onBeforeRemove((ids) => {
      if (this._drag !== drag || !ids.has(drag.edges.id)) return;
      let isRefused = false;
      this._restoreAndTeardown(drag, () => (isRefused = true));
      if (isRefused) this._restoreAfterRemoval(drag);
    });
    /** The new ids that `onto` has put in the record before they are told. */
    let followed: ReadonlyMap<string, string> | undefined;
    const offIds = owner.onIdsChanged(({ renamed }) => {
      if (this._drag !== drag || renamed.size === 0) return;
      const isFollowed = renamed === followed;
      const { id } = drag.edges;
      const isDragged = isFollowed ? [...renamed.values()].includes(id) : renamed.has(id);
      if (!isFollowed) drag.edges = renamedAnnotationEdgeDrag(drag.edges, renamed);
      // The same list reads differently now.
      this._committed = null;
      if (isDragged) this._restoreAndTeardown(drag);
    });
    const offEdited = owner.onEdited((list) => {
      if (this._drag !== drag) return;
      if (annotationsDuringEdgeDrag(drag.edges, list) === null) this._restoreAndTeardown(drag);
    });
    const offLeaving = owner.setUnreleased({
      without: (list) => annotationsBeforeEdgeDrag(drag.edges, list),
      onto: (held, from, next, renamed = new Map()) => {
        const { edges } = drag;
        const { list, drag: rebased } = ontoChange(edges, held, from, next, renamed);
        drag.edges = rebased;
        followed = renamed;
        return {
          list,
          undo: () => {
            drag.edges = edges;
          },
        };
      },
    });
    return () => {
      offRemove();
      offIds();
      offEdited();
      offLeaving();
    };
  }

  /**
   * The dragged annotation leaves, and the edges could not go back while it is
   * there (a neighbour belongs in its old place now). The flush that takes it
   * out puts them back: it is made on the list without the moves, from which
   * the annotation's times in another track come too. It leaves in this task,
   * or not at all (a commit that throws).
   */
  private _restoreAfterRemoval(drag: DragState): void {
    const { edges } = drag;
    queueMicrotask(
      trackOwner(drag.track).setUnreleased({
        without: (list) => annotationsBeforeEdgeDrag(edges, list),
      })
    );
  }

  /** Non-private (underscore convention) so tests can drive moves directly. */
  _onPointerMove = (e: PointerEvent): void => {
    const drag = this._drag;
    if (!drag || e.pointerId !== drag.pointerId || drag.hold?.keepsStill(e)) return;
    // Flush first: what the page did to the dragged annotation since the last
    // move ends the drag here, and this move must not be written then.
    trackOwner(drag.track).list();
    if (this._drag !== drag) return;
    // Its next drawing cancels it: a move writes nothing more.
    if (drag.moved && this.isOutdated) return;
    const deltaPx = e.clientX - drag.startClientX;
    if (!drag.moved && isPastDragThreshold(deltaPx)) this._becomesDrag(drag);
    if (!drag.moved) return;
    if (deltaPx === 0) {
      // A pointer at its press moves nothing, also an edge that is off the
      // grid and only held; what the drag has moved goes back.
      if (drag.edges.touched.size > 0) this._restore(drag);
      return;
    }

    this._move(drag, deltaPx);
  };

  private _becomesDrag(drag: DragState): void {
    drag.moved = true;
    drag.isZoomed = watchZoom(this._host);
  }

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
        seconds: (deltaPx * host.renderSamplesPerPixel) / host.effectiveSampleRate,
        // Beats mode is even in ticks; time mode goes through the seconds.
        ticks: host.scaleMode === 'beats' ? deltaPx * host.ticksPerPixel : undefined,
      },
      tempo: this._tempo,
      // Snapped in both modes. The timeline has no end (#851): no `duration`.
      snap: isSnapping(host)
        ? { seconds: (at) => snapSecondsAt(host, at), tick: tickSnapOf(host) }
        : undefined,
      linkEndpoints: drag.track.linkEndpoints,
    };
    const problem = trackOwner(drag.track).write(
      (current) => {
        const moved = moveAnnotationEdgeDrag(edges, current, move);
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
   * A pointer back at its press: every annotation the drag moved gets the edges
   * it had before, and the drag goes on. A list that would break a rule (an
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
    // As a held clip: the page hid the edge during the drag, and nobody saw where
    // it would go. Or the change that ends the drag is not drawn yet.
    if (drag.moved && (this.isOutdated || !isElementShown(drag.captureEl))) this.cancel();
    else this._teardown();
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

  /** True when an edge is pressed or dragged whose track is not `editable` any more, or
   *  the zoom is another than when the drag measured its pixels. (Another tempo cancels
   *  the drag by itself.) */
  get isOutdated(): boolean {
    const drag = this._drag;
    return drag !== null && (!drag.track.editable || drag.isZoomed());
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
   * Every end of a drag but its release: one write takes back what the drag
   * moved, but for the edges written since. The drag ends first, so a flush
   * inside the write cannot end it a second time. The page's changes are read
   * before that: the drag follows a new id only while it lasts.
   */
  private _restoreAndTeardown(
    drag: DragState,
    onRefused?: (problem: AnnotationProblem) => void
  ): void {
    trackOwner(drag.track).list();
    if (this._drag !== drag) return;
    const restore = drag.edges.touched.size > 0;
    this._teardown();
    if (!restore) return;
    trackOwner(drag.track).write(
      (current) => annotationsBeforeEdgeDrag(drag.edges, current),
      onRefused ?? ((refused) => warnOncePerDrag(drag, refused)),
      // The page's sets that wait may fit once this has landed: not judged for good here.
      { userEdit: false }
    );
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
