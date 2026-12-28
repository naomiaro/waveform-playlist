import { useState } from 'react';
import type { MusicalTime } from '@waveform-playlist/core';

/** Nothing was set: 120 bpm in 4/4. */
const NOTHING_SET: MusicalTime = { tempos: [], meters: [] };

/**
 * The `musicalTime` prop as one object while its content stays the same: written
 * in the JSX it is a new object at each render, and the ruler, the grid and the
 * snap would be worked out again.
 */
export function useStableMusicalTime(given: MusicalTime | null | undefined): MusicalTime {
  const latest = given ?? NOTHING_SET;
  const [kept, setKept] = useState(latest);
  if (kept === latest || JSON.stringify(kept) === JSON.stringify(latest)) return kept;
  setKept(latest);
  return latest;
}
