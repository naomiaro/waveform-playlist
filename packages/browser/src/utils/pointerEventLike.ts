/**
 * An event of `type` that tells what `event` tells of its pointer, for dnd-kit's
 * pointer sensor: the one it waits for where the browser sends another.
 */
export function pointerEventLike(
  event: PointerEvent,
  type: 'pointermove' | 'pointerup',
  view: Window
): PointerEvent {
  const { pointerId, pointerType, isPrimary, buttons } = event;
  const { clientX, clientY, screenX, screenY, ctrlKey, shiftKey, altKey, metaKey } = event;
  return new (view as Window & typeof globalThis).PointerEvent(type, {
    pointerId,
    pointerType,
    isPrimary,
    buttons,
    clientX,
    clientY,
    screenX,
    screenY,
    ctrlKey,
    shiftKey,
    altKey,
    metaKey,
    button: type === 'pointerup' ? 0 : -1,
    bubbles: true,
    cancelable: true,
    composed: true,
  });
}
