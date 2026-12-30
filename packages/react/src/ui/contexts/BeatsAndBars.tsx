import React, { createContext, use, useMemo } from 'react';
import type { MusicalTime } from '@waveform-playlist/core';
import { useDrawnMusicalTime } from './MusicalTime';

export type ScaleMode = 'beats' | 'temporal';

export interface BeatsAndBarsContextValue {
  /** Which ruler is drawn: bars and beats, or minutes and seconds (without a `BeatsAndBarsProvider`). */
  scaleMode: ScaleMode;
  /**
   * The tempos and time signatures of the song, by beat, from the provider above
   * (`MusicalTimeContext`). An empty list is 120 bpm or 4/4. Never write to it.
   * Core's `tempoOf(musicalTime)` converts between beats and seconds.
   */
  musicalTime: MusicalTime;
}

export interface BeatsAndBarsProviderProps {
  /**
   * Which timescale to render. Defaults to `'beats'`. `'temporal'` draws
   * minutes:seconds, as without this provider.
   */
  scaleMode?: ScaleMode;
  children: React.ReactNode;
}

const ScaleModeContext = createContext<ScaleMode>('temporal');

/** Draws the timescale and the grid of the views below in bars and beats, those of the song. */
export function BeatsAndBarsProvider({ scaleMode = 'beats', children }: BeatsAndBarsProviderProps) {
  return <ScaleModeContext value={scaleMode}>{children}</ScaleModeContext>;
}

/** The ruler that is drawn and the song's tempos and time signatures, with or without a `BeatsAndBarsProvider`. */
export function useBeatsAndBars(): BeatsAndBarsContextValue {
  const scaleMode = use(ScaleModeContext);
  const musicalTime = useDrawnMusicalTime();
  return useMemo(() => ({ scaleMode, musicalTime }), [scaleMode, musicalTime]);
}
