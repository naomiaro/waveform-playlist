import { callListeners } from './listeners';

/** Hears the element and `id` changes of one task, after it. */
export type TreeListener = (records: readonly MutationRecord[]) => void;

interface TreeWatch {
  observer: MutationObserver;
  listeners: Set<TreeListener>;
}

const watches = new WeakMap<Node, TreeWatch>();

function startWatch(root: Node): TreeWatch {
  const listeners = new Set<TreeListener>();
  const observer = new MutationObserver((records) => callListeners(listeners, records));
  observer.observe(root, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['id'],
    // A rename and a removal in one task: the records still show the rename.
    attributeOldValue: true,
  });
  const watch = { observer, listeners };
  watches.set(root, watch);
  return watch;
}

/**
 * Tells an element that is linked to another by its DOM id when the answer to
 * `getElementById` may have changed: an element was added to or removed from
 * the tree of `root`, or an `id` changed. All listeners of a tree share one
 * `MutationObserver`. Returns what ends the listening.
 */
export function watchTree(root: Node, listener: TreeListener): () => void {
  const watch = watches.get(root) ?? startWatch(root);
  watch.listeners.add(listener);
  return () => {
    if (!watch.listeners.delete(listener) || watch.listeners.size > 0) return;
    watch.observer.disconnect();
    watches.delete(root);
  };
}
