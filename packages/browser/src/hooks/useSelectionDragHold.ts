import { createContext, useCallback, useLayoutEffect, useRef, type RefObject } from 'react';

/**
 * Called by a selection drag before it first writes the selection while
 * nothing plays. Returns how to put back what the drag changes: a drag that
 * ends without a release changes nothing. Provided by both providers;
 * internal: not exported from the package.
 */
export type HoldSelectionDrag = () => () => void;

export const SelectionDragHoldContext = createContext<HoldSelectionDrag | null>(null);

/** Reads a part of the provider's state, and returns how to write it back. */
type Capture = () => () => void;

/**
 * A provider's side of `SelectionDragHoldContext`. The drag writes through
 * `setSelection`, which also moves the cursor, ends a paused play of an
 * annotation and moves a play that is waiting. The selection is always put
 * back. The rest is not once playback runs, or once a Play, a Stop or a
 * `seekTo` has used the cursor the drag had drawn (`settle`), as in
 * `<daw-editor>`.
 */
export function useSelectionDragHold(
  captureSelection: Capture,
  captureRest: Capture,
  isPlayingRef: RefObject<boolean>
): { hold: HoldSelectionDrag; settle: () => void } {
  const capturesRef = useRef({ captureSelection, captureRest });
  useLayoutEffect(() => {
    capturesRef.current = { captureSelection, captureRest };
  });
  const heldRef = useRef<object | null>(null);

  const hold = useCallback(() => {
    const held = {};
    heldRef.current = held;
    const restoreSelection = capturesRef.current.captureSelection();
    const restoreRest = capturesRef.current.captureRest();
    return () => {
      restoreSelection();
      if (heldRef.current === held && !isPlayingRef.current) restoreRest();
      heldRef.current = null;
    };
  }, [isPlayingRef]);

  const settle = useCallback(() => {
    heldRef.current = null;
  }, []);

  return { hold, settle };
}
