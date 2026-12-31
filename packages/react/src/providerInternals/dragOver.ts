import type { DragEndEvent, DragStartEvent } from '@dnd-kit/abstract';

/**
 * When a drag of ours is over, whatever the app's own listeners do. `dragend` alone
 * does not tell: a listener that cancels the drag as it starts has it sent before a
 * later listener hears `dragstart`, and one that throws keeps it from the later ones.
 * dnd-kit aborts the signal of its operation before it sends `dragend`, each time.
 */

/** The manager that drags the event's source; an event an app or a test made up has none. */
const managerOf = (event: DragStartEvent) => event.operation.source?.manager;

/** At `dragstart`: whether a listener before this one has cancelled the drag. Its end has been sent. */
export const isDragOver = (event: DragStartEvent): boolean =>
  managerOf(event)?.dragOperation.controller?.signal.aborted === true;

/**
 * From `dragstart`: calls `onOver` once when the drag ends. With its `dragend`, after
 * every other listener (also one of `useDragDropMonitor`, which subscribes an inline one
 * again at each render); with `null` when one of them threw, and so kept it from the
 * others. Not called for an event that was made up.
 */
export function onDragOver(
  event: DragStartEvent,
  onOver: (end: DragEndEvent | null) => void
): void {
  const manager = managerOf(event);
  const signal = manager?.dragOperation.controller?.signal;
  if (!manager || !signal) return;
  const onAbort = () => {
    let isOver = false;
    const overWith = (end: DragEndEvent | null) => {
      if (isOver) return;
      isOver = true;
      stopListening();
      onOver(end);
    };
    // dnd-kit calls the listeners there are after the abort: this one is the last.
    const stopListening = manager.monitor.addEventListener('dragend', overWith);
    queueMicrotask(() => overWith(null));
  };
  signal.addEventListener('abort', onAbort, { once: true });
}
