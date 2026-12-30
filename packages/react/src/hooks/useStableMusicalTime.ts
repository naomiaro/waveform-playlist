import { useState } from 'react';
import {
  musicalTimeProblem,
  tempoOf,
  type MusicalTime,
  type SongTempo,
} from '@waveform-playlist/core';

interface HeldMusicalTime {
  musicalTime: MusicalTime;
  /** Converts at its tempos; `null` where the app gave none that can be a song's. */
  tempo: (() => SongTempo) | null;
}

interface Held extends HeldMusicalTime {
  /** What another value is compared with. */
  key: string;
}

/** Nothing was set: 120 bpm in 4/4 is drawn. */
const NOTHING_SET: Held = { key: '', musicalTime: { tempos: [], meters: [] }, tempo: null };

/** A copy: the app can change the lists it gave, and give them again. */
const copyOf = ({ tempos, meters }: MusicalTime): MusicalTime => ({
  tempos: tempos.map(({ beat, bpm, interpolation }) => ({
    beat,
    bpm,
    ...(interpolation === undefined
      ? {}
      : {
          interpolation:
            typeof interpolation === 'object'
              ? { type: interpolation.type, slope: interpolation.slope }
              : interpolation,
        }),
  })),
  meters: meters.map(({ beat, numerator, denominator }) => ({ beat, numerator, denominator })),
});

function hold(given: MusicalTime | null | undefined): Held {
  if (given == null) return NOTHING_SET;
  const problem = musicalTimeProblem(Object(given) as MusicalTime);
  // As it is, for the warning of the view that draws it.
  if (problem !== null) return { key: problem, musicalTime: given, tempo: null };
  const musicalTime = copyOf(given);
  const tempo = tempoOf(musicalTime);
  return { key: JSON.stringify(musicalTime), musicalTime, tempo: () => tempo };
}

/**
 * The `musicalTime` prop as one object while its content stays the same: written
 * in the JSX it is a new object at each render, and the ruler, the snap and the
 * seconds of the annotations would be worked out again.
 */
export function useStableMusicalTime(given: MusicalTime | null | undefined): HeldMusicalTime {
  const latest = hold(given);
  const [held, setHeld] = useState(latest);
  if (held.key === latest.key) return held;
  setHeld(latest);
  return latest;
}
