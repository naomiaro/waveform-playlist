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

let held: HeldPress | null = null;
/** A button's own listener and each shortcut list see the same event. */
const followed = new WeakSet<object>();

/** Its press does nothing for now, and it keeps the focus. */
export function isUnavailable(element: Element): boolean {
  return element.getAttribute?.('aria-disabled') === 'true';
}

/** Space or Enter presses this control: the browser's own, and `role="button"`. */
function isPressed(element: Element, key: string): boolean {
  if (key !== ' ' && key !== 'Enter') return false;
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
  if (!followed.has(event)) {
    followed.add(event);
    if (!event.repeat) {
      held = { on: focused, mayAct: !focused || !isUnavailable(focused) };
    }
  }
  if (!focused || !isPressed(focused, event.key)) return false;
  return !(held?.on === focused && held.mayAct);
}

/** How long after a pointer's release its click can come: a tap's waits until
 *  the browser knows that no second one follows. */
const CLICK_AFTER_RELEASE_MS = 500;

/**
 * Keeps a button that can be unavailable (`aria-disabled="true"`) from acting,
 * as `disabled` would, while it keeps the focus, which `disabled` would take
 * away: a click stops at it while it is unavailable, and so does the click of a
 * press (a pointer's, Space or Enter) that began then and ends once it is
 * available. One press does one thing: a Space that stops a recording does not
 * go on to remove its track. A click with no press before it (a screen
 * reader's, `button.click()`) counts as it comes.
 *
 * Returns a cleanup that takes the listeners off. They are on the button itself
 * and run before its others: a listener on an ancestor does not hear a stopped
 * click, except one of the capture phase. Space and Enter are stopped by
 * preventing the default of their `keydown`, which goes on to the shortcuts.
 */
export function stopUnavailablePresses(button: Element): () => void {
  /** The click of a pointer press that began while it was unavailable is
   *  stopped up to this time (`event.timeStamp`). */
  let refusedUntil = -Infinity;
  let unfollow = (): void => {};
  const forget = (): void => {
    unfollow();
    refusedUntil = -Infinity;
  };

  const onPointerDown = (event: Event): void => {
    forget();
    const view = button.ownerDocument.defaultView;
    if (!isUnavailable(button) || !view) return;
    refusedUntil = Infinity;
    const { pointerId } = event as PointerEvent;
    const onRelease = (release: Event): void => {
      if ((release as PointerEvent).pointerId !== pointerId) return;
      forget();
      // Released elsewhere or cancelled, it clicks nothing here.
      if (release.type === 'pointerup' && release.composedPath().includes(button)) {
        refusedUntil = release.timeStamp + CLICK_AFTER_RELEASE_MS;
      }
    };
    const released = ['pointerup', 'pointercancel'];
    released.forEach((type) => view.addEventListener(type, onRelease, true));
    unfollow = () => {
      released.forEach((type) => view.removeEventListener(type, onRelease, true));
      unfollow = () => {};
    };
  };
  const onKeyDown = (event: Event): void => {
    if (followPress(event as KeyboardEvent, button)) event.preventDefault();
  };
  const onClick = (event: Event): void => {
    // `detail` is 0 for a click no pointer made.
    const isPointers = (event as MouseEvent).detail > 0;
    const isRefused = isPointers && event.timeStamp <= refusedUntil;
    if (isPointers) forget();
    if (isRefused || isUnavailable(button)) event.stopImmediatePropagation();
  };

  button.addEventListener('pointerdown', onPointerDown);
  button.addEventListener('keydown', onKeyDown);
  button.addEventListener('click', onClick, true);
  return () => {
    forget();
    button.removeEventListener('pointerdown', onPointerDown);
    button.removeEventListener('keydown', onKeyDown);
    button.removeEventListener('click', onClick, true);
  };
}
