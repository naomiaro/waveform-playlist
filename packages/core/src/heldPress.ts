import { isToggleInput } from './toggleInput';

/**
 * One press does one thing. A key held down is one press: a `keydown`, then
 * repeats of it, then a `keyup`. The browser forgets that when the first
 * `keydown` was not the control's: each repeat of Space arms the button that
 * has the focus by then, whose `keyup` clicks it, and each repeat of Enter
 * clicks it. So a Space that stopped a take went on to remove its track, whose
 * Remove button had become available meanwhile.
 */
interface HeldPress {
  /** What had the focus at its start. */
  readonly on: unknown;
  /** That was available then. */
  readonly mayAct: boolean;
}

/** The last press of Space and of Enter: another key tapped while one is held
 *  ends nothing (Shift, or the shortcut that ends a take). */
const presses = new Map<string, HeldPress>();
/** A button's own listener and each shortcut list see the same event. */
const followed = new WeakSet<object>();

/** Its press does nothing for now, and it keeps the focus. */
export function isUnavailable(element: Element): boolean {
  return element.getAttribute?.('aria-disabled') === 'true';
}

/** Space or Enter presses this control: the browser's own, and `role="button"`. */
function isPressed(element: Element, key: string): boolean {
  const tag = element.tagName;
  if (tag === 'BUTTON' || tag === 'SUMMARY') return true;
  if (element.getAttribute?.('role') === 'button') return true;
  if (tag === 'A' || tag === 'AREA') return key === 'Enter';
  if (tag !== 'INPUT') return false;
  const { type } = element as HTMLInputElement;
  return isToggleInput(element) || /^(button|submit|reset|image)$/.test(type);
}

/**
 * Follows a `keydown`, from the control's own listener or from a shortcut list.
 * True when its default is to be prevented: the key would press the focused
 * control, and the press is not that control's. It began while the control was
 * unavailable (a shortcut may have taken it) or on another element.
 */
export function followPress(
  event: Pick<KeyboardEvent, 'key' | 'repeat'>,
  focused: Element | undefined
): boolean {
  const { key } = event;
  if (key !== ' ' && key !== 'Enter') return false;
  if (!followed.has(event)) {
    followed.add(event);
    if (!event.repeat) {
      presses.set(key, { on: focused, mayAct: !focused || !isUnavailable(focused) });
    }
  }
  if (!focused || !isPressed(focused, key)) return false;
  const press = presses.get(key);
  return !(press?.on === focused && press.mayAct);
}

/**
 * Keeps a button that can be unavailable (`aria-disabled="true"`) from acting,
 * as `disabled` would, while it keeps the focus, which `disabled` would take
 * away: a click stops at it while it is unavailable, and so does the click of a
 * press (a pointer's, Space or Enter) that began then and ends once it is
 * available. One press does one thing: a Space that stops a recording does not
 * go on to remove its track. A click with no press before it (a screen
 * reader's, `button.click()`) counts as it comes.
 *
 * `button` is the button, or a custom element that draws one in its open shadow
 * root: given that element in its constructor, the rule runs before every
 * listener a page adds to it afterwards.
 *
 * Returns a cleanup that takes the listeners off. They are on `button` itself
 * and run before its others: a listener on an ancestor does not hear a stopped
 * click, except one of the capture phase. Space and Enter are stopped by
 * preventing the default of their `keydown`, which goes on to the shortcuts.
 */
export function stopUnavailablePresses(button: Element): () => void {
  /** The button itself. Read at each event: the element may not have drawn it yet. */
  const pressed = (): Element => button.shadowRoot?.querySelector('button') ?? button;
  /** Follows the pointer press that began while it was unavailable, whose click is stopped. */
  let refused: AbortController | null = null;

  const onPointerDown = (event: Event): void => {
    refused?.abort();
    refused = null;
    const view = button.ownerDocument.defaultView;
    if (!view || !isUnavailable(pressed())) return;
    const press = new AbortController();
    refused = press;
    const end = (): void => {
      press.abort();
      if (refused === press) refused = null;
    };
    const { pointerId, pointerType } = event as PointerEvent;
    const listen = { capture: true, signal: press.signal };
    const isIts = (e: Event): boolean => (e as PointerEvent).pointerId === pointerId;
    view.addEventListener('pointercancel', (e) => isIts(e) && end(), listen);
    view.addEventListener(
      'pointerup',
      (e) => {
        if (!isIts(e)) return;
        // Released elsewhere, it clicks nothing here.
        if (!e.composedPath().includes(button)) return end();
        // A mouse clicks in the task of its release. A tap may click in a later
        // one, at no set time, but before the next press of any pointer.
        if (pointerType === 'mouse') setTimeout(end);
        else view.addEventListener('pointerdown', end, listen);
      },
      listen
    );
  };
  const onKeyDown = (event: Event): void => {
    if (followPress(event as KeyboardEvent, pressed())) event.preventDefault();
  };
  const onClick = (event: Event): void => {
    // A key's, a script's and a screen reader's click comes from no pointer: no
    // `detail`, or the id -1. Firefox gives an assistive press `detail` 1 and the
    // id 0, which a finger has too, but an empty `pointerType`.
    const { detail, pointerId, pointerType } = event as PointerEvent;
    const isPointers = detail > 0 && pointerId !== -1 && pointerType !== '';
    const isRefused = refused !== null && isPointers;
    if (isRefused) {
      refused?.abort();
      refused = null;
    }
    if (isRefused || isUnavailable(pressed())) event.stopImmediatePropagation();
  };

  // In the capture phase: content of the button may keep an event to itself.
  button.addEventListener('pointerdown', onPointerDown, true);
  button.addEventListener('keydown', onKeyDown, true);
  button.addEventListener('click', onClick, true);
  return () => {
    refused?.abort();
    refused = null;
    button.removeEventListener('pointerdown', onPointerDown, true);
    button.removeEventListener('keydown', onKeyDown, true);
    button.removeEventListener('click', onClick, true);
  };
}
