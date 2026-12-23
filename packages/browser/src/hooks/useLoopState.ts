import { useState, useCallback, useEffect, useRef, type RefObject } from 'react';
import { clipTimeSeconds, clipTimeUnits, constantTempo } from '@waveform-playlist/core';
import type { Arrangement, EditorEngine, PlayoutAdapter } from '@waveform-playlist/engine';

export interface UseLoopStateProps {
  engineRef: RefObject<EditorEngine | null>;
  /** The adapter of the engine there is, or of the one being seeded. */
  adapterRef: RefObject<PlayoutAdapter | null>;
  /** Says when the tempo has changed. */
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

/** The tempo there is now, in quarter notes: the adapter's own conversions,
 *  else one bpm (the engine's rule for an adapter that has none). */
function tempoOf(engine: EditorEngine, adapter: PlayoutAdapter | null) {
  const { bpm, ppqn } = engine.getState();
  const single = constantTempo(bpm, [4, 4], ppqn);
  return {
    toBeat: (seconds: number): Beat =>
      (adapter?.secondsToTicksExact?.(seconds) ??
        adapter?.secondsToTicks?.(seconds) ??
        single.secondsToTicks(seconds)) / ppqn,
    toSeconds: (beat: Beat): number =>
      adapter?.ticksToSeconds?.(beat * ppqn) ?? single.ticksToSeconds(beat * ppqn),
  };
}

/** Where `beat` is now: `seconds` itself when that is the same clip time. */
function secondsAt(beat: Beat, seconds: number, toSeconds: (beat: Beat) => number): number {
  const units = clipTimeUnits(toSeconds(beat));
  return units === clipTimeUnits(seconds) ? seconds : clipTimeSeconds(units);
}

/**
 * The loop (on or off, and its region in seconds). This hook owns it (#826):
 * the setters write it here, engine or not, and hand it to the engine there
 * is, which gives it to its adapter. The provider gives each new engine the
 * value (`seedLoop`). Nothing is read back from an engine.
 *
 * The region stays on its beats: when the tempo changes, its seconds are
 * derived again from the beats it was set at, by the tempo there is. The beats
 * outlive the engine, as the ticks of the clips do, so an app that gives a new
 * engine the tempo again moves neither.
 */
export function useLoopState({
  engineRef,
  adapterRef,
  arrangement,
}: UseLoopStateProps): LoopControls {
  const [isLoopEnabled, setIsLoopEnabledState] = useState(false);
  const [loopStart, setLoopStartState] = useState(0);
  const [loopEnd, setLoopEndState] = useState(0);

  // The value outside render: the animation loop, and what a new engine is given.
  const isLoopEnabledRef = useRef(false);
  const loopStartRef = useRef(0);
  const loopEndRef = useRef(0);
  // `null` until there is an engine, whose tempo says which beats they are.
  const loopBeatsRef = useRef<{ start: Beat; end: Beat } | null>(null);

  const writeRegion = useCallback((start: number, end: number) => {
    loopStartRef.current = start;
    loopEndRef.current = end;
    setLoopStartState(start);
    setLoopEndState(end);
  }, []);

  const findBeats = useCallback(
    (engine: EditorEngine) => {
      const { toBeat } = tempoOf(engine, adapterRef.current);
      loopBeatsRef.current = {
        start: toBeat(loopStartRef.current),
        end: toBeat(loopEndRef.current),
      };
    },
    [adapterRef]
  );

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
      const engine = engineRef.current;
      const held = engine?.getState();
      // The same region again is on the beats it had, unless the engine's has
      // moved: the tempo has changed, and this hook is not told yet.
      const isSame =
        from === loopStartRef.current &&
        to === loopEndRef.current &&
        (!held || (from === held.loopStart && to === held.loopEnd));
      if (!isSame) loopBeatsRef.current = null;
      writeRegion(from, to);
      if (!engine) return;
      if (loopBeatsRef.current === null) findBeats(engine);
      engine.setLoopRegion(from, to);
    },
    [engineRef, findBeats, writeRegion]
  );

  const seedLoop = useCallback(
    (engine: EditorEngine) => {
      if (loopBeatsRef.current === null) findBeats(engine);
      engine.setLoopRegion(loopStartRef.current, loopEndRef.current);
      if (isLoopEnabledRef.current) engine.setLoopEnabled(true);
    },
    [findBeats]
  );

  useEffect(
    () =>
      arrangement.subscribe((change) => {
        if (change?.type !== 'recompute') return;
        const engine = engineRef.current;
        const beats = loopBeatsRef.current;
        if (!engine || !beats || beats.end === 0) return;
        const { toSeconds } = tempoOf(engine, adapterRef.current);
        writeRegion(
          secondsAt(beats.start, loopStartRef.current, toSeconds),
          secondsAt(beats.end, loopEndRef.current, toSeconds)
        );
        // The engine has moved the loop it was given. That is another one when
        // it was given this one's seconds at another tempo (a new engine is at
        // 120 bpm), or a loop was set on the engine object.
        engine.setLoopRegion(loopStartRef.current, loopEndRef.current);
      }),
    [arrangement, engineRef, adapterRef, writeRegion]
  );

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
