import { useState, useCallback, useEffect, useRef, type RefObject } from 'react';
import { clipTimeSeconds, clipTimeUnits } from '@waveform-playlist/core';
import { songTempoOf, type Arrangement, type EditorEngine } from '@waveform-playlist/engine';

export interface UseLoopStateProps {
  engineRef: RefObject<EditorEngine | null>;
  /** Has the tempo, and says when it has changed. */
  arrangement: Arrangement;
}

export interface LoopControls {
  isLoopEnabled: boolean;
  loopStart: number;
  loopEnd: number;
  setLoopEnabled: (value: boolean) => void;
  setLoopRegion: (start: number, end: number) => void;
  clearLoopRegion: () => void;
  isLoopEnabledRef: React.RefObject<boolean>;
  /** Give a new engine the loop. */
  seedLoop: (engine: EditorEngine) => void;
}

/** An end of the loop in quarter notes, which a tempo change leaves where it is. */
type Beat = number;

/** Where `beat` is now: `seconds` itself when that is the same clip time. */
function secondsAt(beat: Beat, seconds: number, beatToSeconds: (beat: Beat) => number): number {
  const units = clipTimeUnits(beatToSeconds(beat));
  return units === clipTimeUnits(seconds) ? seconds : clipTimeSeconds(units);
}

/**
 * The loop (on or off, and its region in seconds). This hook owns it (#826):
 * the setters write it here, engine or not, and hand it to the engine there
 * is, which gives it to its adapter. The provider gives each new engine the
 * value (`seedLoop`). Nothing is read back from an engine.
 *
 * The region stays on its beats: when the tempo changes, its seconds are
 * derived again from the beats it was set at, engine or not, as the clips'.
 */
export function useLoopState({ engineRef, arrangement }: UseLoopStateProps): LoopControls {
  const [isLoopEnabled, setIsLoopEnabledState] = useState(false);
  const [loopStart, setLoopStartState] = useState(0);
  const [loopEnd, setLoopEndState] = useState(0);

  // The value outside render: the animation loop, and what a new engine is given.
  const isLoopEnabledRef = useRef(false);
  const loopStartRef = useRef(0);
  const loopEndRef = useRef(0);
  const loopBeatsRef = useRef<{ start: Beat; end: Beat }>({ start: 0, end: 0 });

  const writeRegion = useCallback((start: number, end: number) => {
    loopStartRef.current = start;
    loopEndRef.current = end;
    setLoopStartState(start);
    setLoopEndState(end);
  }, []);

  /** Put the region where its beats are at the tempo there is. */
  const moveToBeats = useCallback(() => {
    const { beatToSeconds } = songTempoOf(arrangement);
    const { start, end } = loopBeatsRef.current;
    writeRegion(
      secondsAt(start, loopStartRef.current, beatToSeconds),
      secondsAt(end, loopEndRef.current, beatToSeconds)
    );
  }, [arrangement, writeRegion]);

  const setLoopEnabled = useCallback(
    (value: boolean) => {
      isLoopEnabledRef.current = value;
      setIsLoopEnabledState(value);
      engineRef.current?.setLoopEnabled(value);
    },
    [engineRef]
  );

  const setLoopRegion = useCallback(
    (start: number, end: number) => {
      const from = Math.min(start, end);
      const to = Math.max(start, end);
      const { secondsToBeat } = songTempoOf(arrangement);
      loopBeatsRef.current = { start: secondsToBeat(from), end: secondsToBeat(to) };
      writeRegion(from, to);
      engineRef.current?.setLoopRegion(from, to);
    },
    [arrangement, engineRef, writeRegion]
  );

  const seedLoop = useCallback((engine: EditorEngine) => {
    engine.setLoopRegion(loopStartRef.current, loopEndRef.current);
    if (isLoopEnabledRef.current) engine.setLoopEnabled(true);
  }, []);

  // Not a layout effect: React ends those while a child suspends and the `<Suspense>` is above
  // the provider, and an engine whose build ends then would get the region of the tempo before.
  useEffect(() => {
    // The tempo can have changed in an effect of a child, or while the provider was hidden.
    moveToBeats();
    return arrangement.subscribe((change) => {
      if (change?.type !== 'recompute' || loopBeatsRef.current.end === 0) return;
      moveToBeats();
      // The engine has moved the loop it has, which is another one when a loop
      // was set on the engine object.
      engineRef.current?.setLoopRegion(loopStartRef.current, loopEndRef.current);
    });
  }, [arrangement, engineRef, moveToBeats]);

  const clearLoopRegion = useCallback(() => setLoopRegion(0, 0), [setLoopRegion]);

  return {
    isLoopEnabled,
    loopStart,
    loopEnd,
    setLoopEnabled,
    setLoopRegion,
    clearLoopRegion,
    isLoopEnabledRef,
    seedLoop,
  };
}
