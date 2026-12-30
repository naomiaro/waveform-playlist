/**
 * A finger on a horizontal range input: a tap or a horizontal drag sets the
 * value, a scroll that starts on the input leaves it as it was (#1293).
 *
 * `touch-action` alone does not do that. A browser sets the value where the
 * finger lands, before it knows whether the finger will scroll, and takes the
 * pointer over (`pointercancel`) afterwards, with the new value left in place
 * (run in Chromium: the same with `auto` and with `pan-y`). So the value of
 * the landing is kept from the input's listeners until the finger has shown
 * what it does.
 */

/**
 * The `touch-action` of a horizontal range input: a vertical pan scrolls and
 * two fingers zoom, a horizontal pan is the input's.
 */
export const SLIDER_TOUCH_ACTION = 'pan-y pinch-zoom';

/**
 * How far a finger moves, in px of the screen, before its direction counts:
 * about where browsers start to scroll. Less is the wobble of a tap.
 */
const TOUCH_SLOP = 10;

/** The inputs with a finger on them that is being followed. */
const followed = new WeakSet<HTMLInputElement>();

/**
 * Sets the value past a setter a framework put on the element itself. React
 * notes what its setter writes and drops the `onChange` of an `input` event
 * that brings nothing new, so a value written through it would not be heard.
 */
function writeValue(input: HTMLInputElement, value: string): void {
  const own = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), 'value');
  if (own?.set) own.set.call(input, value);
  else input.value = value;
}

/**
 * What the finger has shown so far. `pressed`: nothing yet, the value is kept
 * from the listeners. `dragging`: it moved sideways, the values are the
 * finger's. `scrolling`: the browser took it over, the thumb stays put.
 */
type Finger = 'pressed' | 'dragging' | 'scrolling';

/**
 * Call it at each `pointerdown` of a horizontal range input; a pointer that is
 * not a finger is left alone. Until the finger lifts or has moved 10 px, more
 * sideways than up or down, the input's `input` events reach no listener on
 * the input or on anything that holds it (only one that was capturing on the
 * `window` before the press). Then the value is given out with one `input`
 * event, or, when the finger scrolled, the input gets the value back that it
 * had, with no event at all: no undo step is made and no track is selected.
 *
 * ```ts
 * slider.style.touchAction = SLIDER_TOUCH_ACTION;
 * slider.addEventListener('pointerdown', (event) => followSliderTouch(slider, event));
 * ```
 *
 * It listens for one touch only, so there is nothing to detach. ui-components'
 * `BaseSlider`, and every slider made from it, calls it already.
 */
export function followSliderTouch(input: HTMLInputElement, press: PointerEvent): void {
  const view = input.ownerDocument.defaultView;
  if (press.pointerType !== 'touch' || !view || followed.has(input)) return;
  followed.add(input);

  let finger: Finger = 'pressed';
  /** The value to put back: the input's at the press, or the app's since. */
  let before = input.value;
  /** The value the browser set and no listener has seen. */
  let withheld: string | null = null;
  let swiped = false;

  const listening = new AbortController();
  // On the window, before any listener on the way to the input (a track's
  // controls select their track at the new value of a slider in them).
  const onWindow = { capture: true, signal: listening.signal };
  // Touch events go to where the touch began, also when that is not in the
  // page any more.
  const onInput = { passive: true, signal: listening.signal };

  /** A value that is not the browser's is the app's (an Undo, a render). */
  const noteAppValue = (): void => {
    if (input.value !== withheld) before = input.value;
  };
  const giveOut = (): void => {
    if (withheld === null) return;
    // A render meanwhile has drawn the old value again.
    if (input.value !== withheld) writeValue(input, withheld);
    input.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
  };
  const putBack = (): void => {
    noteAppValue();
    if (input.value !== before) writeValue(input, before);
    withheld = null;
  };
  const stop = (): void => {
    followed.delete(input);
    listening.abort();
  };
  /** The touch is over with nothing to give out. */
  const drop = (): void => {
    if (finger === 'pressed') putBack();
    stop();
  };
  const lift = (): void => {
    if (finger !== 'pressed' || swiped || !input.isConnected) {
      drop();
      return;
    }
    stop();
    giveOut();
  };

  const onValue = (event: Event): void => {
    if (finger === 'dragging' || event.composedPath()[0] !== input) return;
    event.stopImmediatePropagation();
    withheld = input.value;
    if (finger === 'scrolling') putBack();
  };
  const onMove = (event: PointerEvent): void => {
    if (finger !== 'pressed') return;
    noteAppValue();
    if (event.pointerId !== press.pointerId) return;
    // On a page zoomed by two fingers a CSS px is several of the screen.
    const slop = TOUCH_SLOP / (view.visualViewport?.scale ?? 1);
    const dx = Math.abs(event.clientX - press.clientX);
    const dy = Math.abs(event.clientY - press.clientY);
    swiped = dy >= slop;
    if (dx < slop || dx <= dy) return;
    finger = 'dragging';
    giveOut();
  };
  const onUp = (event: PointerEvent): void => {
    if (event.pointerId === press.pointerId) lift();
  };
  const onCancel = (event: PointerEvent): void => {
    if (event.pointerId !== press.pointerId || finger !== 'pressed') return;
    // The browser scrolls. The finger is still down, so a value set by its
    // later moves is put back too, until it lifts.
    finger = 'scrolling';
    putBack();
  };
  // A first finger, a mouse or a pen: the finger followed here is not down any
  // more, and its lift was not seen. (A second finger is not the first.)
  const onPress = (event: PointerEvent): void => {
    if (event.isPrimary) drop();
  };

  view.addEventListener('input', onValue, onWindow);
  view.addEventListener('pointermove', onMove, onWindow);
  view.addEventListener('pointerup', onUp, onWindow);
  view.addEventListener('pointercancel', onCancel, onWindow);
  view.addEventListener('pointerdown', onPress, onWindow);

  /** Another finger that began on the input is still down. */
  const touched = (event: TouchEvent): boolean =>
    Array.from(event.touches).some((touch) => touch.target === input);
  const onTouchEnd = (event: TouchEvent): void => {
    if (!touched(event)) lift();
  };
  const onTouchCancel = (event: TouchEvent): void => {
    if (!touched(event)) drop();
  };
  // After `pointercancel` only these come before the browser's next value.
  input.addEventListener('touchmove', noteAppValue, onInput);
  input.addEventListener('touchend', onTouchEnd, onInput);
  input.addEventListener('touchcancel', onTouchCancel, onInput);
}
