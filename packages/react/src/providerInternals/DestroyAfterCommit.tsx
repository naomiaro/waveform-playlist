import { useLayoutEffect } from 'react';
import type React from 'react';
import { useDragDropManager } from '@dnd-kit/react';

type DragManager = NonNullable<ReturnType<typeof useDragDropManager>>;

/** The managers whose `destroy` waits: the effect runs again in StrictMode and after a hide. */
const waiting = new WeakSet<DragManager>();

/** Also for the provider of an app, from the start of a track's drag (`useTrackReorderHandle`). */
export function destroyAfterCommit(manager: DragManager): void {
  if (waiting.has(manager)) return;
  waiting.add(manager);
  const { destroy } = manager;
  manager.destroy = () => {
    if (manager.dragOperation.status.idle) destroy();
    else queueMicrotask(destroy);
  };
}

/**
 * Draws nothing. A `DragDropProvider` that leaves the page during a drag cancels it
 * just after React's commit. dnd-kit destroys its manager in the cleanup of an
 * insertion effect, and that sends `dragend` at once: its handlers set state, or call
 * `flushSync`, inside the commit, which React refuses with an error in the console.
 *
 * Inside every `DragDropProvider` of ours. Nothing puts dnd-kit's own `destroy` back:
 * the manager goes with its provider.
 */
export const DestroyAfterCommit: React.FC = () => {
  const manager = useDragDropManager();
  useLayoutEffect(() => {
    if (manager) destroyAfterCommit(manager);
  }, [manager]);
  return null;
};
