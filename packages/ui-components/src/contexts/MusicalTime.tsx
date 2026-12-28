import { createContext, use } from 'react';
import { musicalTimeProblem, type MusicalTime } from '@waveform-playlist/core';

/** A song in which nothing was set: 120 bpm in 4/4. */
const NOTHING_SET: MusicalTime = Object.freeze({
  tempos: Object.freeze([]),
  meters: Object.freeze([]),
});

/**
 * The tempos and time signatures of the song a view shows, by beat. The browser
 * package's two providers publish it; a view built from this package alone gives
 * its own, and keeps the object while nothing changes. Without one above, and
 * for an empty list: 120 bpm, 4/4. Read it with `useBeatsAndBars()`, which
 * checks it.
 */
export const MusicalTimeContext = createContext<MusicalTime>(NOTHING_SET);

/** What each value was found to be: every reader of a context gets the same object. */
const checked = new WeakMap<object, MusicalTime>();
const warned = new Set<string>();

/** The value given, or, for one that cannot be a song's, 120 bpm in 4/4 with a warning. */
function drawnMusicalTime(given: MusicalTime): MusicalTime {
  const key = Object(given) as MusicalTime;
  const known = checked.get(key);
  if (known) return known;
  const problem = musicalTimeProblem(key);
  const drawn = problem === null ? key : NOTHING_SET;
  checked.set(key, drawn);
  try {
    if (process.env.NODE_ENV !== 'production' && problem !== null && !warned.has(problem)) {
      warned.add(problem);
      console.warn(`[waveform-playlist] musicalTime: ${problem}. 120 bpm in 4/4 is drawn.`);
    }
  } catch {
    /* no process: production */
  }
  return drawn;
}

/** The musical time to draw and snap with. */
export const useDrawnMusicalTime = (): MusicalTime => drawnMusicalTime(use(MusicalTimeContext));

/** For tests: forget what has been warned, so each test sees its own warning. */
export function resetMusicalTimeWarnings(): void {
  warned.clear();
}
