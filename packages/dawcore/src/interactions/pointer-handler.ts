import { pixelsToSeconds } from '@waveform-playlist/core';
import type { SnapTo, MeterEntry } from '@waveform-playlist/core';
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
  _dragOver: boolean;
  /** Suppresses the transient settle daw-timeupdate during stop+play seeks. */
  _inSeekTransition: boolean;
  _setSelectedTrackId(trackId: string | null): void;
  _startPlayhead(): void;
  _stopPlayhead(): void;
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
  // Selection values at pointerdown — restored on cancel so an interrupted
  // drag doesn't destroy a previously committed selection (which the engine
  // still holds; zeroing only the host would desync the two).
  private _preDragSelectionStart = 0;
  private _preDragSelectionEnd = 0;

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
    // One clip gesture at a time, as React's editor (dnd-kit runs one drag):
    // a press of another pointer while a clip press or drag is under way is
    // ignored, and does not end or restart the first.
    if (this._cancelArmedClipDrag) {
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
          const { signal } = gesture;
          this._timeline.addEventListener('pointermove', onMove, { signal });
          this._timeline.addEventListener('pointerup', onUp, { signal });
          this._timeline.addEventListener('pointercancel', onCancel, { signal });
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
    this._preDragSelectionStart = this._host._selectionStartTime;
    this._preDragSelectionEnd = this._host._selectionEndTime;

    try {
      this._timeline.setPointerCapture(e.pointerId);
    } catch (err) {
      console.warn('[dawcore] setPointerCapture failed: ' + String(err));
    }
    // A press while one is in progress (a second touch) keeps one set of
    // listeners, as adding the same listeners again did.
    this._seekGesture?.abort();
    this._seekGesture = new AbortController();
    const { signal } = this._seekGesture;
    this._timeline.addEventListener('pointermove', this._onPointerMove, { signal });
    this._timeline.addEventListener('pointerup', this._onPointerUp, { signal });
    this._timeline.addEventListener('pointercancel', this._onPointerCancel, { signal });
  };

  private _onPointerMove = (e: PointerEvent) => {
    if (!this._timeline) return;

    const currentPx = this._pxFromPointer(e);

    if (!this._isDragging && Math.abs(currentPx - this._dragStartPx) > DRAG_THRESHOLD) {
      this._isDragging = true;
      // Cache snapped start time once — don't recompute every frame
      this._dragStartTime = this._pxToTime(this._dragStartPx);
    }

    if (this._isDragging) {
      const h = this._host;
      const startTime = this._dragStartTime;
      const endTime = this._pxToTime(currentPx);
      // Mutate host fields directly (not @state) and update <daw-selection>
      // imperatively to avoid triggering Lit re-renders at 60fps during drag
      h._selectionStartTime = Math.min(startTime, endTime);
      h._selectionEndTime = Math.max(startTime, endTime);
      const sel = h.shadowRoot?.querySelector('daw-selection') as
        | { startPx: number; endPx: number }
        | undefined;
      if (sel) {
        sel.startPx = this._timeToPx(h._selectionStartTime);
        sel.endPx = this._timeToPx(h._selectionEndTime);
      }
    }
  };

  /** Detach the drag listeners and release capture — shared by the up and
   * cancel terminals so a new listener added to onPointerDown can't be
   * missed on one of them. */
  private _detachTimeline(e: PointerEvent) {
    if (!this._timeline) return;
    try {
      this._timeline.releasePointerCapture(e.pointerId);
    } catch (err) {
      console.warn(
        '[dawcore] releasePointerCapture failed (may already be released): ' + String(err)
      );
    }
    this._seekGesture?.abort();
    this._seekGesture = null;
  }

  private _resetInteractionState() {
    this._isDragging = false;
    this._timeline = null;
    this._timelineRect = null;
    this._activePointerId = null;
  }

  private _onPointerUp = (e: PointerEvent) => {
    if (!this._timeline) return;

    this._detachTimeline(e);

    try {
      if (this._isDragging) {
        this._finalizeSelection();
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
      const sel = h.shadowRoot?.querySelector('daw-selection') as
        | { startPx: number; endPx: number }
        | undefined;
      if (sel) {
        sel.startPx = this._timeToPx(this._preDragSelectionStart);
        sel.endPx = this._timeToPx(this._preDragSelectionEnd);
      }
      h.requestUpdate();
    }

    this._resetInteractionState();
  };

  private _finalizeSelection() {
    const h = this._host;
    if (h._engine) {
      h._engine.setSelection(h._selectionStartTime, h._selectionEndTime);
    }
    h.dispatchEvent(
      new CustomEvent('daw-selection', {
        bubbles: true,
        composed: true,
        detail: { start: h._selectionStartTime, end: h._selectionEndTime },
      })
    );
    h.requestUpdate();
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
        // Tone.js needs stop + play to reschedule audio sources.
        // Suppress the transient settle dispatch — engine.stop() rewinds to
        // the play-start position and the editor's engine-'stop' handler would
        // leak a backward-jumping daw-timeupdate before frames resume at the
        // seek target.
        h._inSeekTransition = true;
        try {
          h._engine.stop();
        } finally {
          h._inSeekTransition = false;
        }
        h._engine.play(time);
        h._startPlayhead();
      } else {
        h._engine.seek(time);
      }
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
