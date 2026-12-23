import { createContext, useCallback, useLayoutEffect, useMemo, useRef } from 'react';

/**
 * What a selection drag writes to while nothing plays. Its release calls
 * `setSelection`; until then the drag only draws. Provided by both providers;
 * internal: not exported from the package.
 */
export interface SelectionDragTarget {
  /** Shows the range as the selection, with the cursor at its start. A paused
   *  play of an annotation, where a Stop returns and a play that is waiting
   *  stay as they are. */
  draw(start: number, end: number): void;
  /** The drag ended without a release: the selection goes back to what it was,
   *  and the cursor too, unless a play, a Stop or a seek has placed it since. */
  putBack(): void;
  /** A take runs: the playhead cannot be moved, and a drag draws nothing (#1294). */
  isPlayheadHeld(): boolean;
}

export const SelectionDragContext = createContext<SelectionDragTarget | null>(null);

export interface SelectionDragTargetOptions {
  /** Left out where nothing records. */
  isPlayheadHeld?: () => boolean;
  /** Shows the selection. Returns the place of its start, or `null` for one that is refused. */
  drawSelection: (start: number, end: number) => number | null;
  /** Reads the selection; returns how to write it back. */
  holdSelection: () => () => void;
  /** Shows the cursor at `position`, until something else places it. */
  drawCursor: (position: number) => void;
  /** The cursor goes back to where it rests. */
  dropCursor: () => void;
}

/** A provider's side of `SelectionDragContext`, with what its `setSelection` calls. */
export function useSelectionDragTarget(options: SelectionDragTargetOptions) {
  const optionsRef = useRef(options);
  const putBackSelectionRef = useRef<(() => void) | null>(null);
  useLayoutEffect(() => {
    optionsRef.current = options;
  });

  /** A new selection, the drag's release included. */
  const endHold = useCallback(() => {
    putBackSelectionRef.current = null;
  }, []);

  const target = useMemo<SelectionDragTarget>(
    () => ({
      draw(start, end) {
        const { holdSelection, drawSelection, drawCursor } = optionsRef.current;
        putBackSelectionRef.current ??= holdSelection();
        const cursor = drawSelection(start, end);
        if (cursor !== null) drawCursor(cursor);
      },
      putBack() {
        const putBackSelection = putBackSelectionRef.current;
        if (putBackSelection === null) return;
        putBackSelectionRef.current = null;
        putBackSelection();
        optionsRef.current.dropCursor();
      },
      isPlayheadHeld: () => optionsRef.current.isPlayheadHeld?.() ?? false,
    }),
    []
  );

  return { target, endHold };
}
