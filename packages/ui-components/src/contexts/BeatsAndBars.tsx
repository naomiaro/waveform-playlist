import React, { createContext, use, useEffect, useMemo, useRef } from 'react';
import {
  PPQN,
  isValidTempo,
  meterProblem,
  shownValue,
  ticksPerBeat,
  ticksPerBar,
} from '@waveform-playlist/core';

export type ScaleMode = 'beats' | 'temporal';

export interface BeatsAndBarsContextValue {
  bpm: number;
  timeSignature: [number, number];
  scaleMode: ScaleMode;
  ticksPerBeat: number;
  ticksPerBar: number;
  /** Whether `bpm` and `timeSignature` make a tempo: `bpm` a finite number
   *  above 0, the meter a whole numerator from 1 to 32 over a power of 2 up to
   *  32 (core's `isValidTempo` and `meterProblem`). Without one the beats
   *  ruler draws no ticks and a musical snap value does not snap; `bpm` and
   *  `timeSignature` are still the values the app passed. */
  hasTempo: boolean;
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

/** Why `bpm` and `timeSignature` make no tempo, or `null` when they make one. */
function tempoProblem(bpm: number, numerator: number, denominator: number): string | null {
  if (!isValidTempo(bpm)) return `bpm must be a finite number above 0, got ${shownValue(bpm)}`;
  const meter = meterProblem(numerator, denominator, PPQN);
  return meter === null ? null : `timeSignature: ${meter}`;
}

export function BeatsAndBarsProvider({
  bpm,
  timeSignature,
  scaleMode = 'beats',
  children,
}: BeatsAndBarsProviderProps) {
  const [numerator, denominator] = timeSignature;
  const problem = tempoProblem(bpm, numerator, denominator);
  // Once per problem for this provider: StrictMode's second effect run and a
  // return to a problem already reported stay quiet.
  const warned = useRef(new Set<string>());
  useEffect(() => {
    if (problem === null || warned.current.has(problem)) return;
    warned.current.add(problem);
    try {
      if (process.env.NODE_ENV !== 'production') {
        console.warn(
          `BeatsAndBarsProvider: ${problem}; there is no tempo: the beats ruler draws no ticks and a musical snap value does not snap.`
        );
      }
    } catch {
      /* no process: production */
    }
  }, [problem]);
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
      hasTempo: problem === null,
    };
  }, [bpm, numerator, denominator, scaleMode, problem]);

  return <BeatsAndBarsContext value={value}>{children}</BeatsAndBarsContext>;
}

export function useBeatsAndBars(): BeatsAndBarsContextValue | null {
  return use(BeatsAndBarsContext);
}
