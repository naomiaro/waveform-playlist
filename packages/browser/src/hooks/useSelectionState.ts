import { useState, useCallback, useRef, type RefObject } from 'react';
import type { StoredSelection } from '@waveform-playlist/core';
import type { EditorEngine } from '@waveform-playlist/engine';
import { requestedSelection } from '../utils/requestedSelection';

export interface UseSelectionStateProps {
  engineRef: RefObject<EditorEngine | null>;
}

export interface SelectionControls {
  selectionStart: number;
  selectionEnd: number;
  /** Stores the two times in order, each held at 0 or later, and returns
   *  what it stored. Not held to the end of the audio (#825): a view that
   *  fills its container is drawn, and selected, past it. Ignored with a
   *  warning unless both times are finite numbers (`requestedSelection`):
   *  nothing changes, and the setter returns `null`. */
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
      // Refused, as a typed non-time is (#951): it would reach the
      // highlight, the cursor and the engine's play.
      const stored = requestedSelection(start, end);
      if (stored === null) return null;
      selectionStartRef.current = stored.start;
      selectionEndRef.current = stored.end;
      setSelectionStartState(stored.start);
      setSelectionEndState(stored.end);
      engineRef.current?.setSelection(stored.start, stored.end);
      return stored;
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
