/**
 * Enter held on an element's inner button: the first `keydown`, then a repeat.
 * Says for each whether the browser would click, which it does unless the
 * `keydown` is prevented. The first one is needed: a repeat whose press began
 * elsewhere is prevented by another rule (core's `stopUnavailablePresses`).
 */
export function holdEnter(el: Element): { first: boolean; repeat: boolean } {
  const goesAhead = (repeat: boolean): boolean =>
    el.shadowRoot!.querySelector('button')!.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'Enter',
        repeat,
        bubbles: true,
        composed: true,
        cancelable: true,
      })
    );
  return { first: goesAhead(false), repeat: goesAhead(true) };
}

/** A page's own listener on the element, ahead of its button: it keeps the keys to itself. */
export function stopKeysOnTheWay(el: Element): void {
  el.addEventListener('keydown', (e) => e.stopPropagation(), { capture: true });
}
