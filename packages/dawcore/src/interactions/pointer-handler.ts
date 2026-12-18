import { pixelsToSeconds } from '@waveform-playlist/core';
import type { SnapTo, MeterEntry, StoredSelection } from '@waveform-playlist/core';
import { snapSecondsAt } from './snap-position';
import { DRAG_THRESHOLD } from './constants';

/** Narrow engine contract for pointer interactions. */
export interface PointerEngineContract {
  setSelection(start: number, end: number): void;
  stop(): void;
  play(time: number): void;
  seek(time: number): void;
  selectTrack(trackId: string | null): void;
}

/** Manages pointer interactions on the timeline: click-to-seek and drag-to-select. */
export interface PointerHandlerHost {
  readonly samplesPerPixel: number;
  readonly _engine: PointerEngineContract | null;
  /** False while the editor is inside another `<daw-editor>`: its shell is inert. */
  readonly _inPage: boolean;
  readonly _isPlaying: boolean;
  readonly effectiveSampleRate: number;
  _currentTime: number;
  _selectionStartTime: number;
  _selectionEndTime: number;
  /** The range drawn by a drag during playback, not the selection yet (#1270). */
  _selectionPreview: StoredSelection | null;
  /** The editor's own method: stores the selection, moves the cursor and what
   *  plays to it, and sends `daw-selection`. */
  setSelection(start: number, end: number): void;
  _dragOver: boolean;
  /** Suppresses the transient settle daw-timeupdate during stop+play seeks. */
  _inSeekTransition: boolean;
  _setSelectedTrackId(trackId: string | null): void;
  /** A cursor move ends a play of an annotation: the next Play is plain (#1082). */
  _endAnnotationPlay(): void;
  _startPlayhead(): void;
  _stopPlayhead(): void;
  /** A play asked for and still starting does not start: the click is the newer request. */
  _cancelStartingPlay(): void;
  /** The engine refused the seek's restart: playback ends at `position`, `daw-error` is sent. */
  _endRefusedPlayback(
    operation: 'seek',
    position: number,
    err: unknown,
    stoppedQuietly: boolean
  ): void;
  dispatchEvent(event: Event): boolean;
  shadowRoot: ShadowRoot | null;
  requestUpdate(): void;
  readonly _clipHandler: {
    tryHandle(target: Element, e: PointerEvent): boolean;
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
  private _dragStartPx = 0;
  private _dragStartTime = 0;
  private _timeline: HTMLElement | null = null;
  // Cached from onPointerDown to avoid forced layout reflows at 60fps during drag
  private _timelineRect: DOMRect | null = null;
  /** Pointer that started the current interaction — a pointercancel from any
   * OTHER pointer (palm rejection on touch) must not kill the active drag. */
  private _activePointerId: number | null = null;
  /** The range the drag has drawn. */
  private _dragRange: StoredSelection | null = null;
  // Selection values at pointerdown — restored on cancel so an interrupted
  // drag doesn't destroy a previously committed selection (which the engine
  // still holds; zeroing only the host would desync the two).
  private _preDragSelectionStart = 0;
  private _preDragSelectionEnd = 0;
  /** The cursor before the first move of a stopped drag took it along, or null. */
  private _preDragCursor: number | null = null;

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

  /** The time of a pixel, snapped with the editor's value (selection and seek). */
  private _pxToTime(px: number): number {
    const h = this._host;
    if (h.scaleMode === 'beats') {
      const tick = px * h.ticksPerPixel;
      return snapSecondsAt(h, h._ticksToSeconds(tick), tick);
    }
    return snapSecondsAt(h, pixelsToSeconds(px, h.samplesPerPixel, h.effectiveSampleRate));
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
          const onMove = (me: Event) => {
            if ((me as PointerEvent).pointerId !== downPointerId) return;
            clipHandler.onPointerMove(me as PointerEvent);
          };
          // This clip drag's listeners: aborted on every way it ends.
          const gesture = new AbortController();
          const detach = (pointerId: number) => {
            this._cancelArmedClipDrag = null;
            this._gesture = null;
            gesture.abort();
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
          this._timeline.addEventListener('pointermove', onMove, { signal });
          this._timeline.addEventListener('pointerup', onUp, { signal });
          this._timeline.addEventListener('pointercancel', onCancel, { signal });
          this._listenForLostEnd(this._timeline, downPointerId, onUp, onCancel, signal);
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
    this._dragStartPx = this._pxFromPointer(e);
    this._isDragging = false;
    this._activePointerId = e.pointerId;
    const seekPointerId = e.pointerId;
    this._gesture = {
      pointerId: seekPointerId,
      pointerType: e.pointerType,
      cancel: () =>
        this._onPointerCancel(new PointerEvent('pointercancel', { pointerId: seekPointerId })),
    };
    this._preDragSelectionStart = this._host._selectionStartTime;
    this._preDragSelectionEnd = this._host._selectionEndTime;

    try {
      this._timeline.setPointerCapture(e.pointerId);
    } catch (err) {
      console.warn('[dawcore] setPointerCapture failed: ' + String(err));
    }
    this._seekGesture = new AbortController();
    const { signal } = this._seekGesture;
    this._timeline.addEventListener('pointermove', this._onPointerMove, { signal });
    this._timeline.addEventListener('pointerup', this._onPointerUp, { signal });
    this._timeline.addEventListener('pointercancel', this._onPointerCancel, { signal });
    this._listenForLostEnd(
      this._timeline,
      seekPointerId,
      this._onPointerUp,
      this._onPointerCancel,
      signal
    );
  };

  /**
   * The end of a press that does not reach the timeline still ends it, as
   * dnd-kit hears a drag's end on the document: a `pointerup` or
   * `pointercancel` of its pointer anywhere in the window (the timeline's own
   * listener runs first and aborts these, so one end is handled once), and
   * the timeline losing the pointer's capture, which cancels the press.
   */
  private _listenForLostEnd(
    timeline: HTMLElement,
    pointerId: number,
    onUp: (e: PointerEvent) => void,
    onCancel: (e: PointerEvent) => void,
    signal: AbortSignal
  ) {
    const ofPointer = (handler: (e: PointerEvent) => void) => (e: Event) => {
      if ((e as PointerEvent).pointerId === pointerId) handler(e as PointerEvent);
    };
    const view = timeline.ownerDocument.defaultView;
    if (view) {
      view.addEventListener('pointerup', ofPointer(onUp), { signal });
      view.addEventListener('pointercancel', ofPointer(onCancel), { signal });
    }
    timeline.addEventListener(
      'lostpointercapture',
      ofPointer(() => onCancel(new PointerEvent('pointercancel', { pointerId }))),
      { signal }
    );
  }

  private _onPointerMove = (e: PointerEvent) => {
    if (!this._timeline || e.pointerId !== this._activePointerId) return;

    const currentPx = this._pxFromPointer(e);

    if (!this._isDragging && Math.abs(currentPx - this._dragStartPx) > DRAG_THRESHOLD) {
      this._isDragging = true;
      // Cache snapped start time once — don't recompute every frame
      this._dragStartTime = this._pxToTime(this._dragStartPx);
    }

    if (this._isDragging) {
      const endTime = this._pxToTime(currentPx);
      this._drawRange({
        start: Math.min(this._dragStartTime, endTime),
        end: Math.max(this._dragStartTime, endTime),
      });
    }
  };

  /**
   * The range of the drag so far. While nothing plays it is the selection
   * already, and the cursor follows its start. During playback it is only
   * shown: a new selection restarts the play, so the release sets it, once
   * (the React editor's rule, #1270). Host fields are written directly (not
   * @state) and <daw-selection> imperatively: no Lit render per move.
   */
  private _drawRange(range: StoredSelection) {
    const h = this._host;
    this._dragRange = range;
    this._showRange(range);
    if (h._isPlaying) {
      h._selectionPreview = range;
      return;
    }
    h._selectionPreview = null;
    h._selectionStartTime = range.start;
    h._selectionEndTime = range.end;
    if (this._preDragCursor === null) {
      this._preDragCursor = h._currentTime;
      // As at any new selection: a Play pressed during the drag is plain.
      h._endAnnotationPlay();
    }
    this._restCursorAt(range.start);
  }

  private _restCursorAt(time: number) {
    const h = this._host;
    if (h._currentTime === time) return;
    h._currentTime = time;
    h._engine?.seek(time);
    h._stopPlayhead();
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
    this._preDragCursor = null;
    this._host._selectionPreview = null;
    this._timeline = null;
    this._timelineRect = null;
    this._activePointerId = null;
  }

  private _onPointerUp = (e: PointerEvent) => {
    if (!this._timeline || e.pointerId !== this._activePointerId) return;

    this._detachTimeline(e);

    try {
      if (this._isDragging) {
        this._commitRange();
      } else {
        this._handleSeekClick(e);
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

    if (this._isDragging) {
      // Cancel = as if the drag never happened: restore the pre-drag
      // selection (the engine still holds it — zeroing only the host would
      // desync the two and destroy a committed selection).
      const h = this._host;
      h._selectionStartTime = this._preDragSelectionStart;
      h._selectionEndTime = this._preDragSelectionEnd;
      h._selectionPreview = null;
      this._showRange({ start: this._preDragSelectionStart, end: this._preDragSelectionEnd });
      // A play started during the drag has a cursor of its own.
      if (this._preDragCursor !== null && !h._isPlaying) this._restCursorAt(this._preDragCursor);
      h.requestUpdate();
    }

    this._resetInteractionState();
  };

  /** The release: the range is the selection, as `editor.setSelection` sets it. */
  private _commitRange() {
    const h = this._host;
    const range = this._dragRange;
    if (!range) return;
    h._selectionPreview = null;
    h.setSelection(range.start, range.end);
  }

  private _handleSeekClick(e: PointerEvent) {
    const h = this._host;
    const px = this._pxFromPointer(e);
    const time = this._pxToTime(px);

    // Clear selection
    h._selectionStartTime = 0;
    h._selectionEndTime = 0;

    // Detect which track was clicked by Y position
    if (this._timeline) {
      const trackRows = this._timeline.querySelectorAll('.track-row');
      for (const row of trackRows) {
        const rowRect = row.getBoundingClientRect();
        if (e.clientY >= rowRect.top && e.clientY < rowRect.bottom) {
          const trackId = (row as HTMLElement).dataset.trackId;
          if (trackId) {
            this._selectTrack(trackId);
          }
          break;
        }
      }
    }

    // Capture playing state before engine calls (stop emits statechange
    // which synchronously flips _isPlaying — use wasPlaying for all guards)
    const wasPlaying = h._isPlaying;

    if (h._engine) {
      h._engine.setSelection(0, 0);
      if (wasPlaying) {
        h._cancelStartingPlay();
        // Tone.js needs stop + play to reschedule audio sources.
        // Suppress the transient settle dispatch — engine.stop() rewinds to
        // the play-start position and the editor's engine-'stop' handler would
        // leak a backward-jumping daw-timeupdate before frames resume at the
        // seek target.
        try {
          h._inSeekTransition = true;
          try {
            h._engine.stop();
          } finally {
            h._inSeekTransition = false;
          }
          h._engine.play(time);
        } catch (err) {
          h._endRefusedPlayback('seek', time, err, true);
          h.requestUpdate();
          return;
        }
        h._startPlayhead();
      } else {
        h._engine.seek(time);
      }
      h._endAnnotationPlay();
    }

    h._currentTime = time;
    if (!wasPlaying) {
      h._stopPlayhead();
    }

    h.dispatchEvent(
      new CustomEvent('daw-seek', {
        bubbles: true,
        composed: true,
        detail: { time },
      })
    );
    h.requestUpdate();
  }

  private _selectTrack(trackId: string) {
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
