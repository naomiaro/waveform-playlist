import { useCallback, useEffect, useRef } from 'react';
import { useDragDropManager } from '@dnd-kit/react';
import { DragDropManager } from '@dnd-kit/dom';

// browser's `utils/dragRegistration.ts` is the same code, for the track
// reorder grip (#1112): a package exports no internal helper, so each keeps
// its own. Change both together.

type Manager = NonNullable<ReturnType<typeof useDragDropManager>>;
type ElementRef = (element: Element | null) => void;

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

/**
 * Whether a `DragDropProvider` holds the manager. Without one, `useDraggable`
 * registers with @dnd-kit/react's module-wide default manager, which keeps
 * every default plugin: its Accessibility plugin then describes a keyboard
 * drag on the part and makes it a toggle (#1112), for a part that nothing
 * can drag. A provider gives its manager its own renderer in a passive
 * effect, which is the only sign of it @dnd-kit/react leaves readable.
 */
function heldByAProvider(manager: Manager | null): boolean {
  return manager != null && manager.renderer !== rendererOfAManagerNoProviderHolds();
}

/**
 * Hands elements to dnd-kit only once a `DragDropProvider` is known to hold
 * the manager they would register with; never under the default manager.
 * `gate(ref)` wraps a dnd-kit ref (stable for a stable `ref`). The check runs
 * in a microtask after this component's passive effects, by which time a
 * provider mounted in the same commit (a parent, whose effects run after its
 * children's) has given its manager its renderer. Elements wait in the order
 * React attached them, and are handed over in that order: a drag handle
 * before its draggable's element, as React attaches children first.
 */
export function useProviderGatedDragRefs(): (ref: ElementRef) => ElementRef {
  const manager = useDragDropManager();
  const held = useRef(false);
  const waiting = useRef(new Map<ElementRef, Element | null>());
  const wrappers = useRef(new Map<ElementRef, ElementRef>());

  useEffect(() => {
    held.current = false;
    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled || !heldByAProvider(manager)) return;
      held.current = true;
      const pending = [...waiting.current];
      waiting.current.clear();
      for (const [ref, element] of pending) ref(element);
    });
    return () => {
      cancelled = true;
    };
  }, [manager]);

  return useCallback((ref: ElementRef) => {
    let wrapper = wrappers.current.get(ref);
    if (!wrapper) {
      wrapper = (element: Element | null) => {
        if (held.current) {
          ref(element);
          return;
        }
        // Not handed over yet: keep the latest, and let dnd-kit forget it.
        waiting.current.delete(ref);
        if (element) waiting.current.set(ref, element);
        else ref(null);
      };
      wrappers.current.set(ref, wrapper);
    }
    return wrapper;
  }, []);
}
