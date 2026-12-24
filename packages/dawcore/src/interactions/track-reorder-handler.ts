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
 * with the other rows' midpoints.
 *
 * The rows are the editor's `.controls-row` wrappers (`data-track-id`), so a
 * custom row takes part like a strip row; the transforms go on the wrapper.
 */

import type { TrackId } from '@waveform-playlist/core';
import type { DraggedTrack } from './drag-watch';
import { isPastDragThreshold } from '@waveform-playlist/core';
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
}

/** A press on a grip, from the pointerdown to its end; its drag may never start. */
interface GripPress {
  readonly trackId: TrackId;
  readonly pointerId: number;
  readonly startY: number;
  readonly gripEl: HTMLElement;
  readonly path: readonly EventTarget[];
  /** The grip's listeners: one controller per press. */
  readonly gesture: AbortController;
  /** A finger's, in a `touch-optimized` editor. */
  readonly hold: TouchHold | null;
}

interface RowInfo {
  el: HTMLElement;
  top: number;
  height: number;
  trackId: TrackId;
}

export class TrackReorderHandler {
  private _host: TrackReorderHost;
  private _trackId: TrackId | null = null;
  /** The point of the dragged row that moves with the pointer (viewport y at the press). */
  private _anchorY = 0;
  private _rows: RowInfo[] = [];
  private _lanes: (RowInfo | null)[] = []; // aligned with _rows indices; null = lane not found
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
    if (this._measure(press)) this._host._onTrackDragStart(press.trackId, press.path);
    else this._endPress();
  }

  /** The rows and lanes as they are when the drag starts. False: nothing to drag. */
  private _measure({ trackId, startY }: GripPress): boolean {
    const column = this._host.shadowRoot?.querySelector('.controls-column');
    if (!column) return false;
    // The editor's `.controls-row` wrappers: a strip row and a custom row
    // (a track's `slot="controls"` content) are the same thing to a drag.
    const rows = [...column.querySelectorAll('.controls-row')] as HTMLElement[];
    this._rows = rows.map((el) => {
      const rect = el.getBoundingClientRect();
      return {
        el,
        top: rect.top,
        height: rect.height,
        trackId: el.dataset.trackId ?? '',
      };
    });
    this._fromIndex = this._rows.findIndex((r) => r.trackId === trackId);
    // A row with no box (an editor with no layout: display: none, a closed
    // <details>) measures every row at zero, and one pixel of movement would
    // send the track to an end: refused (#484).
    if (this._fromIndex === -1 || !(this._rows[this._fromIndex].height > 0)) {
      this._rows = [];
      return false;
    }
    this._trackId = trackId;
    this._targetIndex = this._fromIndex;
    const dragged = this._rows[this._fromIndex];
    const inRow = startY >= dragged.top && startY <= dragged.top + dragged.height;
    this._anchorY = inRow ? startY : dragged.top + dragged.height / 2;

    // Waveform-lane parity (drag-preview spec): snapshot the shadow timeline's
    // .track-row lanes by trackId. Transform-only mirroring: the lanes' DOM
    // order does not change during the drag; the release is one reorderTrack.
    const timeline = this._host.shadowRoot?.querySelector('.timeline');
    const laneEls = timeline ? ([...timeline.querySelectorAll('.track-row')] as HTMLElement[]) : [];
    this._lanes = this._rows.map((r) => {
      const el = laneEls.find((l) => l.getAttribute('data-track-id') === r.trackId) ?? null;
      if (!el) return null;
      const rect = el.getBoundingClientRect();
      return { el, top: rect.top, height: rect.height, trackId: r.trackId };
    });

    const draggedLane = this._lanes[this._fromIndex];
    if (draggedLane) {
      draggedLane.el.setAttribute('data-track-drag-source', '');
      draggedLane.el.style.zIndex = '10';
      draggedLane.el.style.position = 'relative';
    }
    if (!TrackReorderHandler._reducedMotion()) {
      // Displaced rows and ALL lanes animate; the dragged CONTROLS row does not
      // (it pixel-follows the pointer, a transition would make it lag).
      for (let i = 0; i < this._rows.length; i++) {
        if (i !== this._fromIndex) this._rows[i].el.style.transition = 'transform 150ms ease';
        const lane = this._lanes[i];
        if (lane) lane.el.style.transition = 'transform 150ms ease';
      }
    }

    return true;
  }

  /** The dragged track and the order of the rows when its drag started (#848), or null. */
  get draggedTrack(): DraggedTrack | null {
    if (this._trackId === null) return null;
    return { trackId: this._trackId, order: this._rows.map((r) => r.trackId) };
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
    const dragged = this._rows[this._fromIndex];
    dragged.el.style.transform = 'translateY(' + dy + 'px)';
    dragged.el.style.zIndex = '10';
    dragged.el.style.position = 'relative';

    // Target slot: the anchor, moved by dy, crossing another row's midpoint claims its slot.
    const y = this._anchorY + dy;
    let target = this._fromIndex;
    for (let i = 0; i < this._rows.length; i++) {
      if (i === this._fromIndex) continue;
      const mid = this._rows[i].top + this._rows[i].height / 2;
      if (i < this._fromIndex && y < mid) {
        target = i;
        break;
      }
      if (i > this._fromIndex && y > mid) {
        target = i;
      }
    }
    this._targetIndex = target;

    // Shift displaced rows out of the way.
    for (let i = 0; i < this._rows.length; i++) {
      if (i === this._fromIndex) continue;
      const row = this._rows[i];
      let shift = 0;
      if (i > this._fromIndex && i <= target) shift = -dragged.height;
      else if (i < this._fromIndex && i >= target) shift = dragged.height;
      row.el.style.transform = shift === 0 ? '' : 'translateY(' + shift + 'px)';
    }

    // Mirror the preview onto the waveform lanes.
    const draggedLaneInfo = this._lanes[this._fromIndex];
    for (let i = 0; i < this._lanes.length; i++) {
      const lane = this._lanes[i];
      if (!lane || !draggedLaneInfo) continue;
      if (i === this._fromIndex) {
        // Slot-snap the dragged lane to the target slot (not pixel-follow).
        let offset = 0;
        const targetLane = this._lanes[target];
        if (targetLane && target > this._fromIndex) {
          offset =
            targetLane.top + targetLane.height - (draggedLaneInfo.top + draggedLaneInfo.height);
        } else if (targetLane && target < this._fromIndex) {
          offset = targetLane.top - draggedLaneInfo.top;
        }
        lane.el.style.transform = offset === 0 ? '' : 'translateY(' + offset + 'px)';
        continue;
      }
      let laneShift = 0;
      if (i > this._fromIndex && i <= target) laneShift = -draggedLaneInfo.height;
      else if (i < this._fromIndex && i >= target) laneShift = draggedLaneInfo.height;
      lane.el.style.transform = laneShift === 0 ? '' : 'translateY(' + laneShift + 'px)';
    }
  };

  private _onPointerUp = (e: PointerEvent): void => {
    if (e.pointerId !== this._press?.pointerId) return;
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
    for (const row of this._rows) {
      row.el.style.transform = '';
      row.el.style.zIndex = '';
      row.el.style.position = '';
      row.el.style.transition = '';
    }
    for (const lane of this._lanes) {
      if (!lane) continue;
      lane.el.style.transform = '';
      lane.el.style.transition = '';
      lane.el.style.zIndex = '';
      lane.el.style.position = '';
      lane.el.removeAttribute('data-track-drag-source');
    }
    this._lanes = [];
    this._trackId = null;
    this._rows = [];
  }
}
