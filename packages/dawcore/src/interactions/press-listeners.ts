interface PressListeners {
  onMove: (e: PointerEvent) => void;
  onUp: (e: PointerEvent) => void;
  onCancel: (e: PointerEvent) => void;
}

/**
 * Listens for the press of `pointerId`, captured by `element`, on `element`
 * and for what does not reach it: its release or cancel anywhere in the window
 * (`element`'s own listeners run first, and their handler aborts `signal`, so
 * one end is handled once), and the loss of the capture, which cancels it.
 *
 * With a second mouse button the main one alone still decides, as on a native
 * range slider and in the React editor. Its release while another is held is
 * a `pointermove`, not a `pointerup`. The release of the other one takes the
 * capture away, and Chromium takes one set again away too (run): a press in
 * which another button was used goes on without it, and the window's moves are
 * followed outside `element`.
 */
export function listenForPress(
  element: HTMLElement,
  pointerId: number,
  { onMove, onUp, onCancel }: PressListeners,
  signal: AbortSignal
): void {
  const ofPointer = (handler: (e: PointerEvent) => void) => (e: Event) => {
    if ((e as PointerEvent).pointerId === pointerId) handler(e as PointerEvent);
  };
  const cancel = () => onCancel(new PointerEvent('pointercancel', { pointerId }));
  let otherButtonUsed = false;
  const onWindowMove = (e: PointerEvent) => {
    const mainIsHeld = (e.buttons & 1) !== 0;
    if (e.button > 0 && mainIsHeld) otherButtonUsed = true;
    if (e.button === 0 && e.buttons !== 0 && !mainIsHeld) {
      onUp(e);
    } else if (otherButtonUsed && (!mainIsHeld || !element.isConnected)) {
      // The release was lost, or the element is gone (no capture tells of it).
      cancel();
    } else if (!e.composedPath().includes(element)) {
      onMove(e);
    }
  };
  const onLostCapture = (e: PointerEvent) => {
    if (!otherButtonUsed || (e.buttons & 1) === 0) cancel();
  };

  element.addEventListener('pointermove', onMove, { signal });
  element.addEventListener('pointerup', onUp, { signal });
  element.addEventListener('pointercancel', onCancel, { signal });
  element.addEventListener('lostpointercapture', ofPointer(onLostCapture), { signal });
  const view = element.ownerDocument.defaultView;
  if (view) {
    view.addEventListener('pointermove', ofPointer(onWindowMove), { signal });
    view.addEventListener('pointerup', ofPointer(onUp), { signal });
    view.addEventListener('pointercancel', ofPointer(onCancel), { signal });
  }
}
