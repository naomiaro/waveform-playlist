import { useMemo, useSyncExternalStore } from 'react';
import type { Arrangement } from '@waveform-playlist/engine';
import type { MusicalTime } from '@waveform-playlist/core';

/**
 * The tempos and time signatures of `arrangement`, which it holds with or
 * without tracks. The same object until one of them changes
 * (`arrangement.setMusicalTime()`, a MIDI file that brings its own, an undo of
 * either): an edit of the tracks does not re-render. Never write to what it
 * returns. An empty list is 120 bpm or 4/4.
 */
export function useMusicalTime(arrangement: Arrangement): MusicalTime {
  const store = useMemo(
    () => ({
      subscribe: (listener: () => void) => arrangement.subscribe(listener),
      getSnapshot: () => arrangement.musicalTime,
    }),
    [arrangement]
  );
  return useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
}
