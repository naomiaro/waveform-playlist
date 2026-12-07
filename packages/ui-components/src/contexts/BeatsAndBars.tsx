import React, { createContext, use, useMemo } from 'react';
import { ticksPerBeat, ticksPerBar } from '@waveform-playlist/core';

export type ScaleMode = 'beats' | 'temporal';

export interface BeatsAndBarsContextValue {
  bpm: number;
  timeSignature: [number, number];
  scaleMode: ScaleMode;
  ticksPerBeat: number;
  ticksPerBar: number;
}

export interface BeatsAndBarsProviderProps {
  bpm: number;
  timeSignature: [number, number];
  /** Which timescale to render. Defaults to `'beats'`. `'temporal'` draws
   *  minutes:seconds; the tempo stays available, so a musical snap value
   *  (`ClipInteractionProvider`'s `snap`) still snaps to beats. */
  scaleMode?: ScaleMode;
  children: React.ReactNode;
}

const BeatsAndBarsContext = createContext<BeatsAndBarsContextValue | null>(null);

export function BeatsAndBarsProvider({
  bpm,
  timeSignature,
  scaleMode = 'beats',
  children,
}: BeatsAndBarsProviderProps) {
  const [numerator, denominator] = timeSignature;
  const value = useMemo<BeatsAndBarsContextValue>(() => {
    const ts: [number, number] = [numerator, denominator];
    const tpBeat = ticksPerBeat(ts);
    const tpBar = ticksPerBar(ts);
    return {
      bpm,
      timeSignature: ts,
      scaleMode,
      ticksPerBeat: tpBeat,
      ticksPerBar: tpBar,
    };
  }, [bpm, numerator, denominator, scaleMode]);

  return <BeatsAndBarsContext value={value}>{children}</BeatsAndBarsContext>;
}

export function useBeatsAndBars(): BeatsAndBarsContextValue | null {
  return use(BeatsAndBarsContext);
}
