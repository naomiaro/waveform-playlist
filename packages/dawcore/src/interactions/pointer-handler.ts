import {
  isClickRange,
  isPastDragThreshold,
  pixelsToSeconds,
  storedSelection,
  timelinePointerPosition,
} from '@waveform-playlist/core';
import type { SnapTo, MeterEntry, StoredSelection, TrackId } from '@waveform-playlist/core';
import { listenForPress } from './press-listeners';
import { snapSecondsAt } from './snap-position';
import { TouchHold, waitsForHold } from './touch-hold';

/** Narrow engine contract for pointer interactions. */
export interface PointerEngineContract {
  setSelection(start: number, end: number): void;
  selectTrack(trackId: TrackId | null): void;
}

/** Manages pointer interactions on the timeline: click-to-seek and drag-to-select. */
export interface PointerHandlerHost {
  readonly samplesPerPixel: number;
  readonly _engine: PointerEngineContract | null;
  /** False while the editor is inside another `<daw-editor>`: its shell is inert. */
  readonly _inPage: boolean;
  readonly isPlaying: boolean;
  /** A finger holds before it drags a clip or a trim handle. */
  readonly touchOptimized: boolean;
  readonly effectiveSampleRate: number;
  _selectionStartTime: number;
  _selectionEndTime: number;
  /** The range drawn by a drag during playback, not the selection yet (#1270). */
  _selectionPreview: StoredSelection | null;
  /** The selection a press or a drag at rest has drawn over: a cancel puts it back. Null
   *  when none has, or when a new selection has been set since. */
  _selectionBeforeDrag: StoredSelection | null;
  /** The editor's own method: stores the selection, moves the cursor and what
   *  plays to it, and sends `daw-selection`. */
  setSelection(start: number, end: number): void;
  _dragOver: boolean;
  _setSelectedTrackId(trackId: TrackId | null): void;
  /** A click at `seconds` in the track's row (`null`: below the rows): selects the clip there. */
  _selectClipAt(trackId: TrackId | null, seconds: number): void;
  /** The editor's `seekTo()` without its checks: moves the cursor and what
   *  plays, and sends `daw-seek`. */
  _seek(time: number): void;
  /** A take runs: a press selects its track and moves nothing (#1294). */
  readonly _playheadHeld: boolean;
  /** The cursor follows a press and a drag while nothing plays. */
  _dragRestingCursor(position: number): void;
  /** That press or drag is cancelled: the cursor goes back. */
  _cancelRestingDrag(): void;
  dispatchEvent(event: Event): boolean;
  shadowRoot: ShadowRoot | null;
  requestUpdate(): void;
  readonly _clipHandler: {
    tryHandle(target: Element, e: PointerEvent): boolean;
    /** The finger of the press has held: the press is a drag, before any move. */
    onHeld(): void;
    onPointerMove(e: PointerEvent): void;
    onPointerUp(e: PointerEvent): void;
    onPointerCancel(e: PointerEvent): void;
    isActive: boolean;
  } | null;
  readonly scaleMode: 'temporal' | 'beats';
  readonly ticksPerPixel: number;
  readonly bpm: number;
  readonly ppqn: number;
  readonly _meterEntries: readonly MeterEntry[];
  readonly snapTo: SnapTo;
  readonly _secondsToTicks: (seconds: number) => number;
  readonly _ticksToSeconds: (ticks: number) => number;
}

export class PointerHandler {
  private _host: PointerHandlerHost;
  private _isDragging = false;
  private _pressClientX = 0;
  /** The press, from the top of the timeline: its row is selected at the release. */
  private _pressOffsetY = 0;
  private _dragStartTime = 0;
  /** The time of the press as it is, not snapped. */
  private _pressTime = 0;
  private _timeline: HTMLElement | null = null;
  // Cached from onPointerDown to avoid forced layout reflows at 60fps during drag
  private _timelineRect: DOMRect | null = null;
  /** Pointer that started the current interaction — a pointercancel from any
   * OTHER pointer (palm rejection on touch) must not kill the active drag. */
  private _activePointerId: number | null = null;
  /** The range the press or the drag has drawn. */
  private _dragRange: StoredSelection | null = null;

  constructor(host: PointerHandlerHost) {
    this._host = host;
  }

  private _pxFromPointer(e: PointerEvent): number {
    if (!this._timelineRect) {
      console.warn('[dawcore] _pxFromPointer called without timeline reference');
      return 0;
    }
    // .timeline is wider than :host (which has overflow-x: auto).
    // getBoundingClientRect().left already reflects scroll position
    // (goes negative when scrolled), so no scrollLeft adjustment needed.
    return e.clientX - this._timelineRect.left;
  }

  /** The time of a pixel, not snapped. */
  private _pxToSeconds(px: number): number {
    const h = this._host;
    return h.scaleMode === 'beats'
      ? h._ticksToSeconds(px * h.ticksPerPixel)
      : pixelsToSeconds(px, h.samplesPerPixel, h.effectiveSampleRate);
  }

  /**
   * The time under the pointer (selection and seek), snapped with the
   * editor's value and held to the timeline drawn, as in the React editor.
   */
  private _timeAt(e: PointerEvent): number {
    const h = this._host;
    const width = this._timelineRect?.width ?? 0;
    const px = Math.min(Math.max(0, this._pxFromPointer(e)), width);
    const seconds = this._pxToSeconds(px);
    const tick = h.scaleMode === 'beats' ? px * h.ticksPerPixel : undefined;
    const snapped = snapSecondsAt(h, seconds, tick);
    return timelinePointerPosition(seconds, snapped, this._pxToSeconds(width));
  }

  private _timeToPx(time: number): number {
    const h = this._host;
    if (h.scaleMode === 'beats') {
      const tick = h._secondsToTicks(time);
      return tick / h.ticksPerPixel;
    }
    return (time * h.effectiveSampleRate) / h.samplesPerPixel;
  }

  /** The timeline's listeners of the seek / selection press in progress. */
  private _seekGesture: AbortController | null = null;

  /** Cancels the armed clip drag; set while one is armed (#848). */
  private _cancelArmedClipDrag: (() => void) | null = null;

  /**
   * The press in progress (a clip gesture or a seek / selection press): its
   * pointer, and how to cancel it. Null when none is.
   */
  private _gesture: { pointerId: number; pointerType: string; cancel: () => void } | null = null;

  /**
   * Cancel the press in progress, a clip gesture or a seek / selection press,
   * as a `pointercancel` would (the editor's disconnect). Returns whether one
   * was.
   */
  cancelPress(): boolean {
    const gesture = this._gesture;
    if (!gesture) return false;
    gesture.cancel();
    return true;
  }

  /**
   * One press at a time, as React's editor (dnd-kit runs one drag). Only
   * primary presses get here, and a pointer type has one primary pointer at a
   * time: a press of the type of the press in progress means that press's
   * pointer is gone (its end never reached the editor), so it is cancelled
   * and the new one handled. A press of another type (a pen or a touch during
   * a mouse press) is refused.
   */
  private _admitPress(e: PointerEvent): boolean {
    const gesture = this._gesture;
    if (!gesture) return true;
    if (e.pointerType !== gesture.pointerType) return false;
    gesture.cancel();
    return true;
  }

  /**
   * Cancel an armed clip move or trim as a `pointercancel` would: the clip
   * handler reverts it and the timeline's listeners and pointer capture are
   * released. Returns whether a clip drag was armed.
   */
  cancelClipDrag(): boolean {
    const cancel = this._cancelArmedClipDrag;
    if (!cancel) return false;
    cancel();
    return true;
  }

  onPointerDown = (e: PointerEvent) => {
    // A refused editor (inside another <daw-editor>) seeks and selects nothing.
    if (!this._host._inPage) return;
    // Only a primary pointer's main button presses, as in React's editor
    // (dnd-kit's sensor, and a click for the seek): a right press, a pen's
    // barrel button or a second finger does nothing.
    if (!e.isPrimary || e.button !== 0) return;
    if (!this._admitPress(e)) {
      e.preventDefault();
      return;
    }
    // Check if click landed on an interactive clip element
    const clipHandler = this._host._clipHandler;
    if (clipHandler) {
      const target = e.composedPath()[0] as Element;
      if (target && clipHandler.tryHandle(target, e)) {
        // Prevent browser native drag (globe icon) and text selection
        e.preventDefault();
        // Clip handler took over — wire move/up to it
        this._timeline = this._host.shadowRoot?.querySelector('.timeline') as HTMLElement | null;
        if (this._timeline) {
          try {
            this._timeline.setPointerCapture(e.pointerId);
          } catch (err) {
            console.warn('[dawcore] setPointerCapture failed: ' + String(err));
          }
          // Only the pointer that pressed moves and ends this gesture.
          const downPointerId = e.pointerId;
          let hold: TouchHold | null = null;
          const onMove = (me: Event) => {
            if ((me as PointerEvent).pointerId !== downPointerId) return;
            if (hold?.keepsStill(me as PointerEvent)) return;
            clipHandler.onPointerMove(me as PointerEvent);
          };
          // This clip drag's listeners: aborted on every way it ends.
          const gesture = new AbortController();
          const detach = (pointerId: number) => {
            this._cancelArmedClipDrag = null;
            this._gesture = null;
            gesture.abort();
            hold?.end();
            try {
              this._timeline?.releasePointerCapture(pointerId);
            } catch (err) {
              console.warn(
                '[dawcore] releasePointerCapture failed (may already be released): ' + String(err)
              );
            }
            this._timeline = null;
          };
          const onUp = (ue: Event) => {
            if ((ue as PointerEvent).pointerId !== downPointerId) return;
            try {
              clipHandler.onPointerUp(ue as PointerEvent);
            } finally {
              detach((ue as PointerEvent).pointerId);
            }
          };
          // pointercancel fires INSTEAD of pointerup on touch interruption /
          // pen leaving range / OS gestures — the clip drag must be reverted
          // or it stays armed and its transaction stays open. Only the
          // initiating pointer's cancel counts (palm rejection cancels the
          // palm's pointer, not the drag).
          const onCancel = (ce: Event) => {
            if ((ce as PointerEvent).pointerId !== downPointerId) return;
            try {
              clipHandler.onPointerCancel(ce as PointerEvent);
            } finally {
              detach((ce as PointerEvent).pointerId);
            }
          };
          // Escape and the editor's disconnect cancel the drag the same way (#848).
          this._cancelArmedClipDrag = () => {
            try {
              clipHandler.onPointerCancel(
                new PointerEvent('pointercancel', { pointerId: downPointerId })
              );
            } finally {
              detach(downPointerId);
            }
          };
          this._gesture = {
            pointerId: downPointerId,
            pointerType: e.pointerType,
            cancel: this._cancelArmedClipDrag,
          };
          const { signal } = gesture;
          listenForPress(this._timeline, downPointerId, { onMove, onUp, onCancel }, signal);
          if (waitsForHold(this._host, e)) {
            hold = new TouchHold(e, target as HTMLElement, {
              axis: 'x',
              onHeld: () => clipHandler.onHeld(),
              onLeft: this._gesture.cancel,
            });
          }
        }
        return;
      }
    }

    this._timeline = this._host.shadowRoot?.querySelector('.timeline') as HTMLElement | null;
    if (!this._timeline) {
      console.warn(
        '[dawcore] PointerHandler: .timeline not found in shadow root — seek/selection ignored'
      );
      return;
    }

    this._timelineRect = this._timeline.getBoundingClientRect();
    this._pressClientX = e.clientX;
    this._pressOffsetY = e.clientY - this._timelineRect.top;
    this._dragStartTime = this._timeAt(e);
    this._pressTime = this._pxToSeconds(this._pxFromPointer(e));
    this._isDragging = false;
    this._activePointerId = e.pointerId;
    const seekPointerId = e.pointerId;
    this._gesture = {
      pointerId: seekPointerId,
      pointerType: e.pointerType,
      cancel: () =>
        this._onPointerCancel(new PointerEvent('pointercancel', { pointerId: seekPointerId })),
    };

    try {
      this._timeline.setPointerCapture(e.pointerId);
    } catch (err) {
      console.warn('[dawcore] setPointerCapture failed: ' + String(err));
    }
    this._seekGesture = new AbortController();
    const { signal } = this._seekGesture;
    const listeners = {
      onMove: this._onPointerMove,
      onUp: this._onPointerUp,
      onCancel: this._onPointerCancel,
    };
    listenForPress(this._timeline, seekPointerId, listeners, signal);
    // The window loses the focus under the press: it is cancelled, as in the
    // React editor, also when a release follows.
    this._timeline.ownerDocument.defaultView?.addEventListener('blur', this._gesture.cancel, {
      signal,
    });
    if (e.pointerType === 'touch') {
      // A press with a second finger is a gesture of the browser's and seeks
      // nothing: it gives no click either, which is what the React editor hears.
      const onFinger = (other: PointerEvent) => {
        if (other.pointerType === 'touch' && other.pointerId !== seekPointerId) this.cancelPress();
      };
      this._timeline.ownerDocument.defaultView?.addEventListener('pointerdown', onFinger, {
        signal,
        capture: true,
      });
      // Not drawn: it may be the start of a scroll, which the browser reports
      // only later.
      return;
    }
    if (!this._host.isPlaying && !this._host._playheadHeld) this._drawPress();
  };

  /**
   * A press at rest shows where its release will put the cursor, and no
   * range, as in the React editor. Drawing only: a cancel puts both back.
   */
  private _drawPress() {
    const h = this._host;
    this._dragRange = { start: this._dragStartTime, end: this._dragStartTime };
    h._selectionBeforeDrag ??= { start: h._selectionStartTime, end: h._selectionEndTime };
    h._selectionStartTime = 0;
    h._selectionEndTime = 0;
    h._dragRestingCursor(this._dragStartTime);
    this._showRange({ start: 0, end: 0 });
  }

  private _onPointerMove = (e: PointerEvent) => {
    if (!this._timeline || e.pointerId !== this._activePointerId) return;
    if (this._host._playheadHeld) {
      // A take began under the drag.
      if (this._isDragging) this._onPointerCancel(e);
      return;
    }

    if (isPastDragThreshold(e.clientX - this._pressClientX)) this._isDragging = true;

    if (this._isDragging) {
      // In order.
      const range = storedSelection(this._dragStartTime, this._timeAt(e));
      if (range) this._drawRange(range);
    }
  };

  /**
   * The range of the drag so far. While nothing plays it is the selection
   * already, and the cursor follows its start. During playback it is only
   * shown: a new selection moves the play, so the release sets it, once
   * (the React editor's rule, #1270), and a range too short to be one is not
   * shown. Host fields are written directly (not @state) and <daw-selection>
   * imperatively: no Lit render per move.
   */
  private _drawRange(range: StoredSelection) {
    const h = this._host;
    this._dragRange = range;
    if (h.isPlaying) {
      h._selectionPreview = isClickRange(range) ? null : range;
    } else {
      h._selectionPreview = null;
      h._selectionBeforeDrag ??= { start: h._selectionStartTime, end: h._selectionEndTime };
      h._selectionStartTime = range.start;
      h._selectionEndTime = range.end;
      h._dragRestingCursor(range.start);
    }
    this._showRange(
      h._selectionPreview ?? { start: h._selectionStartTime, end: h._selectionEndTime }
    );
  }

  private _showRange(range: StoredSelection) {
    const sel = this._host.shadowRoot?.querySelector('daw-selection') as
      | { startPx: number; endPx: number }
      | undefined;
    if (!sel) return;
    sel.startPx = this._timeToPx(range.start);
    sel.endPx = this._timeToPx(range.end);
  }

  /** Detach the drag listeners and release capture — shared by the up and
   * cancel terminals so a new listener added to onPointerDown can't be
   * missed on one of them. */
  private _detachTimeline(e: PointerEvent) {
    if (!this._timeline) return;
    // Listeners first: releasing the capture fires lostpointercapture.
    this._seekGesture?.abort();
    this._seekGesture = null;
    this._gesture = null;
    try {
      this._timeline.releasePointerCapture(e.pointerId);
    } catch (err) {
      console.warn(
        '[dawcore] releasePointerCapture failed (may already be released): ' + String(err)
      );
    }
  }

  private _resetInteractionState() {
    this._isDragging = false;
    this._dragRange = null;
    this._host._selectionPreview = null;
    this._timeline = null;
    this._timelineRect = null;
    this._activePointerId = null;
  }

  private _onPointerUp = (e: PointerEvent) => {
    if (!this._timeline || e.pointerId !== this._activePointerId) return;
    if (this._host._playheadHeld) {
      // Nothing is sought, and what was drawn before the take began goes back.
      if (!this._isDragging) this._selectPressedRow(true);
      this._onPointerCancel(e);
      return;
    }

    this._detachTimeline(e);

    try {
      const range = this._dragRange;
      // A range too short to be a selection is a click where it was pressed,
      // as in the React editor.
      if (range && !isClickRange(range)) {
        this._selectPressedRow(false);
        this._host.setSelection(range.start, range.end);
      } else {
        this._handleSeekClick();
      }
    } catch (err) {
      console.warn('[dawcore] Pointer interaction failed: ' + String(err));
    } finally {
      this._resetInteractionState();
    }
  };

  /** pointercancel fires INSTEAD of pointerup on touch interruption / pen
   * leaving range / OS gestures — discard the interaction (no seek, no
   * selection finalize) and detach the drag listeners, or the still-attached
   * move handler keeps mutating the selection on hover with a stale rect. */
  private _onPointerCancel = (e: PointerEvent) => {
    if (!this._timeline) return;
    // Only the initiating pointer's cancel ends the interaction — a palm
    // touch that the OS rejects fires pointercancel for the PALM's pointer.
    if (e.pointerId !== this._activePointerId) return;

    this._detachTimeline(e);

    if (this._dragRange) {
      // As if the press never happened: the selection it drew over, which the
      // engine holds all along (also one built during the drag), goes back. A
      // selection the page has set during the drag is the editor's and stays.
      const h = this._host;
      const held = h._selectionBeforeDrag;
      h._selectionBeforeDrag = null;
      if (held) {
        h._selectionStartTime = held.start;
        h._selectionEndTime = held.end;
      }
      this._showRange({ start: h._selectionStartTime, end: h._selectionEndTime });
      h._cancelRestingDrag();
      h.requestUpdate();
    }

    this._resetInteractionState();
  };

  private _handleSeekClick() {
    const h = this._host;

    // Clear selection
    h._selectionBeforeDrag = null;
    h._selectionStartTime = 0;
    h._selectionEndTime = 0;

    this._selectPressedRow(true);

    h._engine?.setSelection(0, 0);
    h._seek(this._dragStartTime);
    h.requestUpdate();
  }

  /**
   * The release of a click or a selection drag selects the track whose row
   * was pressed; a cancelled press selects none, as in the React editor. A
   * click selects the clip there too, or clears the selected one beside the
   * clips (#1113); not one on the ruler, which is on no track.
   */
  private _selectPressedRow(isClick: boolean) {
    if (!this._timeline) return;
    const y = this._timeline.getBoundingClientRect().top + this._pressOffsetY;
    const pressed = [...this._timeline.querySelectorAll<HTMLElement>('.track-row')].find((row) => {
      const rect = row.getBoundingClientRect();
      return rect.top <= y && y < rect.bottom;
    });
    const trackId = pressed?.dataset.trackId ?? null;
    if (trackId !== null) this._selectTrack(trackId);
    if (isClick && this._pressOffsetY >= 0) this._host._selectClipAt(trackId, this._pressTime);
  }

  private _selectTrack(trackId: TrackId) {
    const h = this._host;
    // The editor owns the selection and hands it to the engine (2026-11-29).
    h._setSelectedTrackId(trackId);
    h.dispatchEvent(
      new CustomEvent('daw-track-select', {
        bubbles: true,
        composed: true,
        detail: { trackId },
      })
    );
  }
}
