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

interface Held {
  readonly putBackSelection: () => void;
  readonly putBackCursor: (() => void) | null;
}

export interface SelectionDragTargetOptions {
  isPlaying: boolean;
  /** Left out where nothing records. */
  isPlayheadHeld?: () => boolean;
  draw: (start: number, end: number) => void;
  /** Reads the selection; returns how to write it back. */
  holdSelection: () => () => void;
  /** The same for the cursor. */
  holdCursor: () => () => void;
  /** The cursor is placed where it is drawn: a Stop returns there, and the
   *  next Play is plain. */
  restAtCursor: () => void;
}

/** A provider's side of `SelectionDragContext`, with what its controls call. */
export function useSelectionDragTarget(options: SelectionDragTargetOptions) {
  const { isPlaying } = options;
  const optionsRef = useRef(options);
  const heldRef = useRef<Held | null>(null);
  useLayoutEffect(() => {
    optionsRef.current = options;
  });

  /** Something else has placed the cursor. */
  const releaseCursor = useCallback(() => {
    if (heldRef.current) heldRef.current = { ...heldRef.current, putBackCursor: null };
  }, []);

  // A play that was waiting has started under the drag: the cursor is its own.
  useLayoutEffect(() => {
    if (isPlaying) releaseCursor();
  }, [isPlaying, releaseCursor]);

  /** A Play or a Stop during the drag acts on the cursor it has drawn, as if
   *  the drag had been released there. */
  const settleCursor = useCallback(() => {
    if (heldRef.current?.putBackCursor) optionsRef.current.restAtCursor();
    releaseCursor();
  }, [releaseCursor]);

  /** A new selection, the drag's release included. */
  const endHold = useCallback(() => {
    heldRef.current = null;
  }, []);

  const target = useMemo<SelectionDragTarget>(
    () => ({
      draw(start, end) {
        const { holdSelection, holdCursor, draw } = optionsRef.current;
        const held = heldRef.current;
        heldRef.current = {
          putBackSelection: held?.putBackSelection ?? holdSelection(),
          putBackCursor: held?.putBackCursor ?? holdCursor(),
        };
        draw(start, end);
      },
      putBack() {
        const held = heldRef.current;
        heldRef.current = null;
        held?.putBackSelection();
        held?.putBackCursor?.();
      },
      isPlayheadHeld: () => optionsRef.current.isPlayheadHeld?.() ?? false,
    }),
    []
  );

  return { target, releaseCursor, settleCursor, endHold };
}
