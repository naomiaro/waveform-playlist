import { leavesTouchHold, movesHeldItem, TOUCH_HOLD_DELAY } from '@waveform-playlist/core';

/**
 * Lit's `@touchmove` of a part that is dragged after a hold: a listener that
 * may prevent the scroll has to be on the part before the finger lands, or
 * the browser sends touch moves it no longer lets the page cancel.
 */
export const CANCELABLE_TOUCH: EventListenerObject & AddEventListenerOptions = {
  handleEvent() {},
  passive: false,
};

/** True when the press waits for the hold before it drags: a finger, in a `touch-optimized` editor. */
export function waitsForHold(host: { readonly touchOptimized: boolean }, e: PointerEvent): boolean {
  return host.touchOptimized && e.pointerType === 'touch';
}

interface TouchHoldOptions {
  /** The way that counts, as for a mouse: along the timeline, or up and down. */
  axis: 'x' | 'y';
  /** The finger held for core's `TOUCH_HOLD_DELAY`: the item is picked up. */
  onHeld: () => void;
  /** It moved too far first (core's `leavesTouchHold`): this press drags nothing. */
  onLeft?: () => void;
}

/**
 * One finger's press on something it drags after a hold, as React's editor
 * with `touchOptimized` (dnd-kit's delay). The hold picks the item up; it
 * follows the finger past the drag threshold. Until the hold is over the browser
 * scrolls from the press (the part's `touch-action` allows it) and then ends
 * it with a `pointercancel`. From then on `element`'s touch moves and its
 * context menu, which a long press asks for, are prevented until `end()`.
 */
export class TouchHold {
  private _listeners = new AbortController();
  private _timer: ReturnType<typeof setTimeout>;
  private _isWaiting = true;
  /** Where the finger pressed, and where it was when the hold was over, along the axis. */
  private readonly _press: number;
  private _hold: number;
  private readonly _axis: 'x' | 'y';
  private _hasMoved = false;

  constructor(
    press: PointerEvent,
    element: HTMLElement,
    { axis, onHeld, onLeft }: TouchHoldOptions
  ) {
    const { pointerId, clientX, clientY } = press;
    const { signal } = this._listeners;
    this._axis = axis;
    this._press = this._hold = this._at(press);
    this._timer = setTimeout(() => {
      this._isWaiting = false;
      onHeld();
    }, TOUCH_HOLD_DELAY);

    const ofPointer = (handler: (e: PointerEvent) => void) => (e: Event) => {
      if ((e as PointerEvent).pointerId === pointerId) handler(e as PointerEvent);
    };
    const move = ofPointer((e) => {
      if (!this._isWaiting) return;
      if (!leavesTouchHold(e.clientX - clientX, e.clientY - clientY)) {
        this._hold = this._at(e);
        return;
      }
      this.end();
      onLeft?.();
    });
    const end = ofPointer(() => this.end());
    // On the window, before the drag's own listeners: the pointer may be
    // captured by another element than the one pressed.
    const view = element.ownerDocument.defaultView;
    view?.addEventListener('pointermove', move, { signal, capture: true });
    view?.addEventListener('pointerup', end, { signal, capture: true });
    view?.addEventListener('pointercancel', end, { signal, capture: true });

    const prevent = (e: Event) => {
      if (!this._isWaiting && e.cancelable) e.preventDefault();
    };
    element.addEventListener('touchmove', prevent, { signal, passive: false });
    element.addEventListener('contextmenu', prevent, { signal });
  }

  private _at(e: PointerEvent): number {
    return this._axis === 'x' ? e.clientX : e.clientY;
  }

  /**
   * True for a move that moves nothing: the finger has not held long enough
   * yet, or it has, and has not moved past the drag threshold since (core's
   * `movesHeldItem`). Once it has, the item follows it for good. Its lift, which
   * ends the hold first, is asked too: a drag's release is its last move.
   */
  keepsStill(e: PointerEvent): boolean {
    if (this._hasMoved) return false;
    if (this._isWaiting) return true;
    const at = this._at(e);
    this._hasMoved = movesHeldItem(at - this._press, at - this._hold);
    return !this._hasMoved;
  }

  /** The press is over, or its drag is: no drag starts, and nothing is prevented any more. */
  end(): void {
    clearTimeout(this._timer);
    this._listeners.abort();
  }
}
