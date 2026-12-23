/** The main button's bit in `MouseEvent.buttons`. */
const MAIN_BUTTON = 1;

/**
 * Whether a `mousedown` starts a press of its own: the main button, with no
 * other one held. A main button pressed while another is held gives a
 * `mousedown` and no `pointerdown` (the pointer was down already), so a part
 * that follows mouse events asks this to press as one that follows pointer
 * events does.
 */
export function isMainButtonPress(event: {
  readonly button: number;
  readonly buttons: number;
}): boolean {
  return event.button === 0 && (event.buttons & ~MAIN_BUTTON) === 0;
}
