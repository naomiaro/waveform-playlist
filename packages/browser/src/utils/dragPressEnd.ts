/** The primary button's bit in `buttons`. */
const PRIMARY = 1;

/**
 * Ends a dnd-kit drag as the browser and `<daw-editor>` do, where dnd-kit's
 * pointer sensor alone does not. Called with the `pointerdown` of a press that
 * may become a drag; follows it to its end.
 *
 * **A mouse or a pen: the main button's release ends it, also while another
 * button is held.** The browser sends `pointerup` with the last button only;
 * before that the release is a `pointermove`, which the sensor takes for a
 * move. The sensor is given the `pointerup` it waits for.
 *
 * **A finger: the lift of a drag is no press.** After a touch that did not
 * move, the browser sends a mouse press and a click where the finger was,
 * which would seek on the timeline under a clip that was held and lifted.
 * Preventing the `touchend` keeps them away. A tap, which dragged nothing,
 * keeps its own.
 */
export function followDragPress(press: PointerEvent, isDragging: () => boolean): void {
  const target = press.target;
  const view = target instanceof Node ? target.ownerDocument?.defaultView : null;
  if (!view) return;
  const { pointerId } = press;
  const listeners = new AbortController();
  const options = { capture: true, signal: listeners.signal };
  const end = () => listeners.abort();
  // On the window, so before the sensor's own listeners, which are on the document.
  const listen = (type: string, handler: (event: PointerEvent) => void) =>
    view.addEventListener(
      type,
      (event) => {
        if ((event as PointerEvent).pointerId === pointerId) handler(event as PointerEvent);
      },
      options
    );
  listen('pointercancel', end);

  if (press.pointerType !== 'touch') {
    listen('pointerup', end);
    listen('pointermove', (event) => {
      if (event.buttons === 0 || (event.buttons & PRIMARY) !== 0) return;
      end();
      const { clientX, clientY, screenX, screenY, buttons, pointerType, isPrimary } = event;
      const up = { pointerId, pointerType, isPrimary, clientX, clientY, screenX, screenY, buttons };
      event.target?.dispatchEvent(
        new view.PointerEvent('pointerup', {
          ...up,
          button: 0,
          bubbles: true,
          cancelable: true,
          composed: true,
        })
      );
    });
    return;
  }

  listen('pointerup', () => {
    if (!isDragging()) {
      end();
      return;
    }
    // The finger's `touchend` follows its `pointerup`.
    const lift = (event: Event) => {
      if (event.type === 'touchend' && event.cancelable) event.preventDefault();
      end();
    };
    view.addEventListener('touchend', lift, { ...options, passive: false });
    view.addEventListener('touchcancel', lift, options);
    view.addEventListener('pointerdown', end, options);
  });
}
