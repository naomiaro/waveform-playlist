import { useCallback, useEffect, useRef } from 'react';
import { useDragDropManager } from '@dnd-kit/react';
import { DragDropManager } from '@dnd-kit/dom';

type Manager = NonNullable<ReturnType<typeof useDragDropManager>>;

/** A callback ref as `useDraggable` and `useSortable` return them (`ref`, `handleRef`). */
type DragElementRef = (element: Element | null) => void;

let defaultRenderer: unknown;

/**
 * The renderer a manager has until a `DragDropProvider` gives it its own,
 * read once from a manager made for the purpose and destroyed at once.
 */
function rendererOfAManagerNoProviderHolds(): unknown {
  if (defaultRenderer === undefined) {
    const probe = new DragDropManager({ plugins: [], sensors: [], modifiers: [] });
    defaultRenderer = probe.renderer;
    probe.destroy();
  }
  return defaultRenderer;
}

/** Whether a `DragDropProvider` holds the manager (see `useProviderGatedDragRefs`). */
function heldByAProvider(manager: Manager | null): boolean {
  return manager != null && manager.renderer !== rendererOfAManagerNoProviderHolds();
}

/**
 * Keeps a draggable's elements away from dnd-kit until a `DragDropProvider`
 * is known to be above it.
 *
 * With no provider, `useDraggable` and `useSortable` register with
 * @dnd-kit/react's module-wide default manager, which keeps every default
 * plugin: its `Accessibility` plugin then describes a keyboard drag on the
 * element, makes it a toggle (`aria-pressed`) and sets `aria-grabbed`, on a
 * part that nothing can drag (#1112). The library's clip parts and track
 * reorder grip use this hook; a custom draggable part can too.
 *
 * Returns `gate`: `gate(ref)` wraps a ref from `useDraggable` or
 * `useSortable` (the same wrapper for the same ref, so it is stable for a
 * stable `ref`). Elements attached before a provider is confirmed wait, and
 * are handed over in the order React attached them (a drag handle before its
 * draggable's element, as React attaches children first). Under no provider
 * they never reach dnd-kit.
 *
 * How it knows: @dnd-kit/react does not export its context, so the hook reads
 * the one sign of a provider it leaves readable. `DragDropProvider` gives its
 * manager a renderer of its own in an effect; a manager no provider holds
 * keeps the default renderer of `@dnd-kit/abstract`. The check runs in a
 * microtask after this component's effects, by which time a provider mounted
 * in the same commit (a parent, whose effects run after its children's) has
 * set it. An upgrade of @dnd-kit must keep that sign, or this hook keeps
 * every element from dnd-kit (or hands them all over); its tests
 * (`ui/__tests__/clipDragAccessibility.test.tsx` and the providers') fail then.
 *
 * @example
 * const { ref, handleRef } = useDraggable({ id });
 * const gate = useProviderGatedDragRefs();
 * return <div ref={gate(ref)}><button ref={gate(handleRef)}>Grip</button></div>;
 */
export function useProviderGatedDragRefs(): (ref: DragElementRef) => DragElementRef {
  const manager = useDragDropManager();
  const held = useRef(false);
  const waiting = useRef(new Map<DragElementRef, Element | null>());
  const wrappers = useRef(new Map<DragElementRef, DragElementRef>());

  // A provider keeps one manager for its life, and adding or removing one
  // remounts what is under it: the manager a component reads never changes.
  useEffect(() => {
    queueMicrotask(() => {
      if (!heldByAProvider(manager)) return;
      held.current = true;
      const pending = [...waiting.current];
      waiting.current.clear();
      for (const [ref, element] of pending) ref(element);
    });
  }, [manager]);

  return useCallback((ref: DragElementRef) => {
    let wrapper = wrappers.current.get(ref);
    if (!wrapper) {
      wrapper = (element: Element | null) => {
        if (held.current) {
          ref(element);
          return;
        }
        // Not handed over yet: keep the latest (dnd-kit has never seen it).
        waiting.current.delete(ref);
        if (element) waiting.current.set(ref, element);
      };
      wrappers.current.set(ref, wrapper);
    }
    return wrapper;
  }, []);
}
