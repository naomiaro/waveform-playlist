import { useState, useCallback, useRef, type RefObject } from 'react';
import type { PlaylistEngine } from '@waveform-playlist/engine';

export interface UseSelectionStateProps {
  engineRef: RefObject<PlaylistEngine | null>;
}

/** A selection as it is stored: `start <= end`, both 0 or later. */
export interface StoredSelection {
  start: number;
  end: number;
}

export interface SelectionControls {
  selectionStart: number;
  selectionEnd: number;
  /** Stores the two times in order, each held at 0 or later, and returns
   *  what it stored. Not held to the end of the audio (#825): a view that
   *  fills its container is drawn, and selected, past it. A time that is NaN
   *  (or does not convert to a number) is refused: nothing changes, and the
   *  setter returns `null`. */
  setSelection: (start: number, end: number) => StoredSelection | null;
  selectionStartRef: React.RefObject<number>;
  selectionEndRef: React.RefObject<number>;
}

/**
 * The selection (start and end, in seconds). This hook owns it (#826): the
 * setter writes it here, engine or not, and hands it to the engine there is.
 * The provider gives each new engine the value from the refs. Nothing is
 * read back from an engine.
 *
 * Note: The provider wraps this setter with playback side-effects
 * (updating currentTime, restarting playback), and uses the pair the setter
 * returns for them, never its own arguments (#825).
 */
export function useSelectionState({ engineRef }: UseSelectionStateProps): SelectionControls {
  const [selectionStart, setSelectionStartState] = useState(0);
  const [selectionEnd, setSelectionEndState] = useState(0);

  // The value outside render: the animation loop, and what a new engine is given.
  const selectionStartRef = useRef(0);
  const selectionEndRef = useRef(0);

  const setSelection = useCallback(
    (start: number, end: number): StoredSelection | null => {
      const from = Math.max(0, Math.min(start, end));
      const to = Math.max(0, start, end);
      // `Math.max(0, NaN)` is NaN: a NaN time, or from plain JavaScript a
      // value that does not convert to a number (`undefined`, `'abc'`), would
      // reach the highlight, the cursor and the engine's play. Refused, as a
      // typed non-time is (#951). Checked on the results, which is what
      // would carry the NaN.
      if (Number.isNaN(from) || Number.isNaN(to)) return null;
      selectionStartRef.current = from;
      selectionEndRef.current = to;
      setSelectionStartState(from);
      setSelectionEndState(to);
      engineRef.current?.setSelection(from, to);
      return { start: from, end: to };
    },
    [engineRef]
  );

  return {
    selectionStart,
    selectionEnd,
    setSelection,
    selectionStartRef,
    selectionEndRef,
  };
}
