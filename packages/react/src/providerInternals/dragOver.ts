import type { DragEndEvent, DragStartEvent } from '@dnd-kit/abstract';

/**
 * When a drag of ours is over, whatever the app's own listeners do. `dragend` alone
 * does not tell: a listener that cancels the drag as it starts has it sent before a
 * later listener hears `dragstart`, and one that throws keeps it from the later ones.
 * dnd-kit aborts the signal of its operation before it sends `dragend`, each time.
 */

/** The manager that drags the event's source; an event an app or a test made up has none. */
const managerOf = (event: DragStartEvent | DragEndEvent) => event.operation.source?.manager;

/** The signal of the operation its manager has: that of the event's drag, until another starts. */
const signalOf = (event: DragStartEvent | DragEndEvent) =>
  managerOf(event)?.dragOperation.controller?.signal;

/** At `dragstart`: whether a listener before this one has cancelled the drag. Its end has been sent. */
export const isDragOver = (event: DragStartEvent): boolean => signalOf(event)?.aborted === true;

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
  const signal = signalOf(event);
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

/** Which drag an `onDragEnd` is called for: an app may call it later than dnd-kit does. */
export interface DragEnds {
  /**
   * From `dragstart`: calls `onOver` when the drag ends, as `onDragOver` does. What it
   * returns commits the release, for an `onDragEnd` that comes later; null when there is
   * nothing left to commit. It is held until the next drag is released; one that is
   * cancelled, or whose end is lost to a listener that threw, leaves it. One that we drop
   * ourselves (let go before a zoom is drawn, or while it is hidden) is a release to
   * dnd-kit, and replaces it.
   */
  watch(event: DragStartEvent, onOver: (end: DragEndEvent | null) => (() => void) | null): void;
  /**
   * At `onDragEnd`: whether the event ends its drag now. One of a drag that is over
   * commits what is held of it, once, or nothing, and leaves the drag under way alone.
   */
  isNow(event: DragEndEvent): boolean;
}

/**
 * The operations and signals of the drags that are over, added after every handler has
 * had its `dragend`. One for every hook: a component that is mounted anew gets the
 * events of the one before.
 */
const over = new WeakSet<object>();

/**
 * One per hook. `isOwnData`: whether the data of a draggable names something the hook
 * drags and has. An app may hand every event of its provider to several hooks, and drag
 * things of its own there: a drag that is not the hook's own leaves what it holds, and is
 * not warned about.
 */
export function createDragEnds(isOwnData: (data: Record<string, unknown>) => boolean): DragEnds {
  const isOwn = (event: DragStartEvent | DragEndEvent) => {
    const data = event.operation.source?.data;
    return data != null && isOwnData(data);
  };
  /** The ends of this hook's own drags. One it took now, another hook may still have to hear of. */
  const taken = new WeakSet<object>();
  /** The ends of other drags: the app can have the thing by the time it calls, made at the drop. */
  const foreign = new WeakSet<object>();
  /** The last drag that started. Whether it is the hook's own is asked then: what is held can be removed. */
  let started: { signal: AbortSignal; isOwnDrag: boolean } | undefined;
  let held: { operation: object; commit: () => void } | null = null;
  return {
    watch(event, onOver) {
      const signal = signalOf(event);
      const isOwnDrag = isOwn(event);
      // A made-up start has no signal, and its end will have none either.
      if (signal) started = { signal, isOwnDrag };
      onDragOver(event, (end) => {
        if (!isOwnDrag) {
          if (end) foreign.add(end.operation);
          onOver(end);
          return;
        }
        if (signal) over.add(signal);
        if (end) {
          over.add(end.operation);
          taken.add(end.operation);
        }
        const commit = onOver(end);
        if (end && !end.canceled) held = commit ? { operation: end.operation, commit } : null;
      });
    },
    isNow(event) {
      const { operation, canceled } = event;
      if (held?.operation === operation) {
        const { commit } = held;
        held = null;
        if (!canceled) commit();
        return false;
      }
      // Made up, by a test for example: it is of whatever drag there is.
      if (!managerOf(event)) return true;
      const signal = signalOf(event);
      // dnd-kit has aborted the signal at an end, and keeps it until all have heard of it.
      const isAtEnd = signal?.aborted === true;
      const isOwnDrag =
        isAtEnd && started?.signal === signal
          ? started.isOwnDrag
          : !foreign.has(operation) && (taken.has(operation) || isOwn(event));
      if (!isOwnDrag) return false;
      // A hook that heard no start (`onDragEnd` wired alone) takes an end as it comes.
      const isKnown = taken.has(operation) || over.has(operation) || (signal && over.has(signal));
      if ((isAtEnd || !started) && !isKnown) {
        taken.add(operation);
        return true;
      }
      try {
        if (process.env.NODE_ENV !== 'production' && !canceled) {
          console.warn(
            '[waveform-playlist] onDragEnd was called for a drag that is not the last one ' +
              'released, or was committed already: it changes nothing.'
          );
        }
      } catch {
        // No `process` (no bundler): a production page.
      }
      return false;
    },
  };
}
