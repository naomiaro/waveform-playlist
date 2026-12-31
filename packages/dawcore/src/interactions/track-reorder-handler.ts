/**
 * Vertical track-reorder drag for the controls column. Follows the
 * pointer-handler host pattern: pointerdown on a `<daw-track-grip>` (handed
 * in by the editor's `_beginTrackReorder`) + setPointerCapture, Y-midpoint
 * hit testing against control rows, translate preview, commit on pointerup,
 * revert on pointercancel. Covers mouse, touch, and pen uniformly.
 *
 * The target follows the pointer's MOVEMENT (#484): a grip may be anywhere
 * on the page, so the dragged row's anchor (the press point when it lies in
 * the row, else the row's centre) moves by the pointer's dy and is compared
 * with the other rows' midpoints (core's `trackDropIndex`, the React editor's
 * rule too).
 *
 * The preview is the layout of the new order (core's `computeTrackLayout`), so
 * every row and lane is drawn where the drop puts it, whatever their heights.
 * It is worked out from the page as it is on each move and each frame of the
 * drag: a scroll or a row that changes its height leaves the dragged row under
 * the pointer and the target on the row that is there (#615).
 *
 * The rows are the editor's `.controls-row` wrappers (`data-track-id`), so a
 * custom row takes part like a strip row; the transforms go on the wrapper.
 */

import type { EdgeScroll, EdgeScrollPointer, TrackId } from '@waveform-playlist/core';
import type { DraggedTrack } from './drag-watch';
import {
  applyTrackOrderPreview,
  computeTrackLayout,
  createEdgeScroll,
  drawnScaleY,
  isPastDragThreshold,
  trackDragAnchorOffset,
  trackDropIndex,
} from '@waveform-playlist/core';
import { listenForPress } from './press-listeners';
import { TouchHold, waitsForHold } from './touch-hold';

export interface TrackReorderHost {
  readonly isConnected: boolean;
  shadowRoot: ShadowRoot | null;
  /** A finger holds before it drags a grip. */
  readonly touchOptimized: boolean;
  reorderTrack(trackId: TrackId, toIndex: number): void;
  /** The drag of a track has started, from a press with this composed path. */
  _onTrackDragStart(trackId: TrackId, pressPath: readonly EventTarget[]): void;
  /** Moves the controls column to where the scroll area has been scrolled to. */
  _syncScroll(): void;
}

/** A press on a grip, from the pointerdown to its end; its drag may never start. */
interface GripPress {
  readonly trackId: TrackId;
  readonly pointerId: number;
  readonly startX: number;
  readonly startY: number;
  readonly gripEl: HTMLElement;
  readonly path: readonly EventTarget[];
  /** The grip's listeners: one controller per press. */
  readonly gesture: AbortController;
  /** A finger's, in a `touch-optimized` editor. */
  readonly hold: TouchHold | null;
}

/** A track in the drag: its row and its lane of the timeline (null: not found). */
interface DragRow {
  readonly id: TrackId;
  readonly row: HTMLElement;
  readonly lane: HTMLElement | null;
}

/** The rows as they are without the drag's shifts. */
interface RowsLayout {
  /** The first row's top (viewport y). */
  readonly top: number;
  /** Pixels of the viewport in a CSS pixel of the editor (a `zoom` or a scale around it). */
  readonly scale: number;
  /** In CSS pixels, as a `translateY()` is. */
  readonly heights: readonly number[];
}

const SLIDE_DURATION = '150ms';

/**
 * A row that slides measures 99.99997 for its 100, and a shift that differs by
 * that starts the slide again: heights in the steps browsers lay out in.
 */
const inLayoutSteps = (height: number) => Math.round(height * 64) / 64;

/** Draws a row or lane `y` px from its place. */
function shift(el: HTMLElement, y: number): void {
  setStyle(el, 'transform', y === 0 ? '' : 'translateY(' + y + 'px)');
}

/** Whether changes of its place slide. In two longhands: `transition` reads back in another form. */
function slides(el: HTMLElement, isAnimated: boolean): void {
  setStyle(el, 'transitionProperty', isAnimated ? 'transform' : '');
  setStyle(el, 'transitionDuration', isAnimated ? SLIDE_DURATION : '');
}

/** Written only when it differs: this runs on every frame. */
function setStyle(
  el: HTMLElement,
  name: 'transform' | 'transitionProperty' | 'transitionDuration' | 'zIndex',
  value: string
): void {
  if (el.style[name] !== value) el.style[name] = value;
}

export class TrackReorderHandler {
  private _host: TrackReorderHost;
  private _trackId: TrackId | null = null;
  /** The pointer's viewport y at its last move. */
  private _pointerY = 0;
  /** Of the lanes, and of what is around the editor. Null for a drag that does not scroll near an edge. */
  private _edgeScroll: { readonly lanes: EdgeScroll; readonly around: EdgeScroll } | null = null;
  /** From the pointer to the dragged row's top, and to the point that picks the target (viewport). */
  private _rowOffset = 0;
  private _anchorOffset = 0;
  private _isAnimated = false;
  private _frame: number | null = null;
  private _rows: readonly DragRow[] = [];
  private _fromIndex = 0;
  private _targetIndex = 0;

  private _press: GripPress | null = null;

  constructor(host: TrackReorderHost) {
    this._host = host;
  }

  private static _reducedMotion(): boolean {
    return (
      typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
    );
  }

  /**
   * A press on a grip. It is a drag once the pointer has moved past core's
   * `DRAG_THRESHOLD` up or down, as in the React editor, or, for a finger in a
   * `touch-optimized` editor, once it has held; the row follows that finger past
   * the same distance.
   */
  onGrab = (trackId: TrackId, e: PointerEvent, gripEl: HTMLElement): void => {
    if (this.isActive) return; // one drag at a time
    this._endPress();
    const { pointerId } = e;
    const gesture = new AbortController();
    this._press = {
      trackId,
      pointerId,
      startX: e.clientX,
      startY: e.clientY,
      gripEl,
      path: e.composedPath(),
      gesture,
      hold: waitsForHold(this._host, e)
        ? new TouchHold(e, gripEl, {
            axis: 'y',
            onHeld: () => this._startDrag(),
            onLeft: () => this._endPress(),
          })
        : null,
    };
    try {
      gripEl.setPointerCapture(pointerId);
    } catch {
      // Fabricated pointerIds (tests) can't be captured — listeners still work.
    }
    const { signal } = gesture;
    const listeners = {
      onMove: this._onPointerMove,
      onUp: this._onPointerUp,
      onCancel: this._onPointerCancel,
    };
    listenForPress(gripEl, pointerId, listeners, signal);
  };

  private _endPress(): void {
    const press = this._press;
    if (!press) return;
    this._press = null;
    press.hold?.end();
    // Listeners first: releasing the capture fires lostpointercapture.
    press.gesture.abort();
    try {
      press.gripEl.releasePointerCapture(press.pointerId);
    } catch {
      // already released / fabricated pointerId
    }
  }

  /** The press becomes a drag of its track; one with nothing to drag ends. */
  private _startDrag(): void {
    const press = this._press;
    if (!press) return;
    if (!this._measure(press)) {
      this._endPress();
      return;
    }
    this._pointerY = press.startY;
    this._edgeScroll = this._makeEdgeScroll({ x: press.startX, y: press.startY });
    this._frame = requestAnimationFrame(this._onFrame);
    this._host._onTrackDragStart(press.trackId, press.path);
  }

  /**
   * A grip above or below the dragged row, which may be anywhere on the page,
   * moves the track by how far the pointer goes: near an edge it scrolls nothing
   * (a trim neither).
   */
  private _makeEdgeScroll(pointer: EdgeScrollPointer): typeof this._edgeScroll {
    const root = this._host.shadowRoot;
    const area = root?.querySelector('.scroll-area');
    const column = root?.querySelector('.controls-column');
    if (!area || !column || this._anchorOffset !== 0) return null;
    return {
      lanes: createEdgeScroll(area, this._overLanes(pointer)),
      // Where a pinch zoom shows the names alone, the lanes are not in the window.
      around: createEdgeScroll(column, pointer),
    };
  }

  /** The track names and the ruler are beside the scroll area: a pointer over them is over the lanes. */
  private _overLanes({ x, y }: EdgeScrollPointer): EdgeScrollPointer {
    const boxOf = (selector: string) =>
      this._host.shadowRoot?.querySelector(selector)?.getBoundingClientRect();
    const area = boxOf('.scroll-area');
    if (!area) return { x, y };
    const names = boxOf('.controls-column') ?? area;
    const ruler = boxOf('.ruler-viewport') ?? area;
    return {
      x: x >= names.left && x < area.left ? area.left : x,
      y: y >= ruler.top && y < area.top ? area.top : y,
    };
  }

  /** The rows and lanes of the drag, and where its row was pressed. False: nothing to drag. */
  private _measure({ trackId, startY }: GripPress): boolean {
    const column = this._host.shadowRoot?.querySelector('.controls-column');
    if (!column) return false;
    const timeline = this._host.shadowRoot?.querySelector('.timeline');
    const lanes = timeline ? ([...timeline.querySelectorAll('.track-row')] as HTMLElement[]) : [];
    // The editor's `.controls-row` wrappers: a strip row and a custom row
    // (a track's `slot="controls"` content) are the same thing to a drag.
    const rows = ([...column.querySelectorAll('.controls-row')] as HTMLElement[]).map((row) => {
      const id = row.dataset.trackId ?? '';
      const lane = lanes.find((l) => l.getAttribute('data-track-id') === id) ?? null;
      return { id, row, lane };
    });
    const from = rows.findIndex((r) => r.id === trackId);
    if (from === -1) return false;
    const rect = rows[from].row.getBoundingClientRect();
    // A row with no box (an editor with no layout: display: none, a closed
    // <details>) measures every row at zero, and one pixel of movement would
    // send the track to an end: refused (#484).
    if (!(rect.height > 0)) return false;
    this._rows = rows;
    this._trackId = trackId;
    this._fromIndex = from;
    this._targetIndex = from;
    this._rowOffset = rect.top - startY;
    this._anchorOffset = trackDragAnchorOffset(startY, rect.top, rect.height);
    this._isAnimated = !TrackReorderHandler._reducedMotion();
    rows[from].lane?.setAttribute('data-track-drag-source', '');
    return true;
  }

  /**
   * The rows without the drag's shifts: they are the last children of the
   * column, whose box no shift changes and which scrolls with them. Null while
   * they have no box.
   */
  private _layout(): RowsLayout | null {
    const column = this._rows[this._fromIndex]?.row.parentElement;
    if (!column) return null;
    const scale = drawnScaleY(column);
    const heights = this._rows.map(({ row }) =>
      inLayoutSteps(row.getBoundingClientRect().height / scale)
    );
    if (!(heights[this._fromIndex] > 0)) return null;
    const total = heights.reduce((sum, height) => sum + height, 0);
    return { top: column.getBoundingClientRect().bottom - total * scale, scale, heights };
  }

  /**
   * Picks the target and draws the preview for the pointer's place and the rows
   * as they are now. False: the rows are not drawn.
   */
  private _update(): boolean {
    const layout = this._layout();
    if (this._trackId === null || !layout) return false;
    const { top, scale, heights } = layout;
    const trackId = this._trackId;
    this._targetIndex = trackDropIndex(
      heights,
      this._fromIndex,
      (this._pointerY + this._anchorOffset - top) / scale
    );

    const heightById = new Map(this._rows.map(({ id }, i) => [id, heights[i]]));
    const topsOf = (rows: readonly DragRow[]) =>
      computeTrackLayout(
        rows.map(({ id }) => id),
        heightById
      ).topById;
    const home = topsOf(this._rows);
    const shown = topsOf(
      applyTrackOrderPreview(this._rows, { trackId, toIndex: this._targetIndex })
    );
    for (const { id, row, lane } of this._rows) {
      const homeTop = home.get(id) ?? 0;
      const toPlace = (shown.get(id) ?? 0) - homeTop;
      const isDragged = id === trackId;
      // The dragged row follows the pointer, and does not animate (it would
      // lag); its lane goes to its place, as the others do.
      shift(row, isDragged ? (this._pointerY + this._rowOffset - top) / scale - homeTop : toPlace);
      if (!isDragged) slides(row, this._isAnimated);
      if (lane) {
        shift(lane, toPlace);
        slides(lane, this._isAnimated);
      }
      if (isDragged) {
        // Over the others, which are positioned too (the editor's stylesheet).
        for (const el of lane ? [row, lane] : [row]) setStyle(el, 'zIndex', '10');
      }
    }
    return true;
  }

  /**
   * One update per frame while a track is dragged: a scroll, of the editor or
   * of anything around it, and a row that changes its height move the rows
   * with no pointer event. A scroll event does not leave the shadow tree it
   * happens in, so there is no one place to listen for it. Near an edge the
   * frame scrolls by itself, as the React editor does (core's `createEdgeScroll`).
   */
  private _onFrame = (): void => {
    this._frame = requestAnimationFrame(this._onFrame);
    if (!this._update() || !this._edgeScroll) return;
    const { lanes, around } = this._edgeScroll;
    if (!lanes.step() && !around.step()) return;
    // The column follows the scroll event, which comes with the next frame.
    this._host._syncScroll();
    this._update();
  };

  /** The dragged track and the order of the rows when its drag started (#848), or null. */
  get draggedTrack(): DraggedTrack | null {
    if (this._trackId === null) return null;
    return { trackId: this._trackId, order: this._rows.map((r) => r.id) };
  }

  /** True while a track is dragged: not for a press that has not moved or held far enough. */
  get isActive(): boolean {
    return this._trackId !== null;
  }

  /** Abort any in-progress drag and reset state. Called by the editor on
   *  disconnect — without this, a drag interrupted by editor removal (with no
   *  pointercancel delivered) would leave the handler wedged and silently
   *  block every future grab. */
  cancel(): void {
    this._cleanup();
  }

  /**
   * Cancel the drag in progress only when `gripEl` started it: a grip that
   * leaves the page mid-drag gets no pointerup, pointercancel or
   * lostpointercapture, and every later grab would be ignored (#484).
   */
  cancelFrom(gripEl: HTMLElement): void {
    if (this._press?.gripEl === gripEl) this._cleanup();
  }

  private _onPointerMove = (e: PointerEvent): void => {
    const press = this._press;
    if (!press || e.pointerId !== press.pointerId || press.hold?.keepsStill(e)) return;
    const dy = e.clientY - press.startY;
    if (!this.isActive && isPastDragThreshold(dy)) this._startDrag();
    if (!this.isActive) return;
    this._pointerY = e.clientY;
    const pointer = { x: e.clientX, y: e.clientY };
    this._edgeScroll?.lanes.move(this._overLanes(pointer));
    this._edgeScroll?.around.move(pointer);
    this._update();
  };

  private _onPointerUp = (e: PointerEvent): void => {
    if (e.pointerId !== this._press?.pointerId) return;
    // A scroll since the last frame.
    this._update();
    const trackId = this._trackId;
    const target = this._targetIndex;
    const from = this._fromIndex;
    this._cleanup();
    if (trackId !== null && target !== from) {
      this._host.reorderTrack(trackId, target);
    }
  };

  private _onPointerCancel = (e: PointerEvent): void => {
    if (e.pointerId !== this._press?.pointerId) return;
    this._cleanup();
  };

  private _cleanup(): void {
    this._endPress();
    if (this._frame !== null) cancelAnimationFrame(this._frame);
    this._frame = null;
    for (const { row, lane } of this._rows) {
      for (const el of lane ? [row, lane] : [row]) {
        shift(el, 0);
        slides(el, false);
        setStyle(el, 'zIndex', '');
      }
      lane?.removeAttribute('data-track-drag-source');
    }
    this._trackId = null;
    this._edgeScroll = null;
    this._rows = [];
  }
}
