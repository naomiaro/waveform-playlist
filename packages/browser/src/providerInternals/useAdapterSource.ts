import { useMemo, useRef } from 'react';
import type { PlayoutAdapter } from '@waveform-playlist/engine';
import type { PlayoutAdapterSource } from '../contexts/providerContexts';
import { deferred, type Deferred } from '../utils/deferred';

export interface AdapterSource {
  /** What `PlayoutAdapterContext` gives to the WAV export. */
  readonly source: PlayoutAdapterSource;
  /** An engine is being built. */
  isExpected(): void;
  /** `adapterRef` holds the adapter of the new engine, or null: none is coming. */
  settled(): void;
}

/**
 * The playout adapter for a reader that can wait for it (the WAV export, #759):
 * an export asked for while an engine is being built gets the one it brings,
 * as a play does. Keeps its identity.
 */
export function useAdapterSource(
  adapterRef: React.RefObject<PlayoutAdapter | null>
): AdapterSource {
  // True before the first build too: its effect has not run yet.
  const isComingRef = useRef(true);
  const waitRef = useRef<Deferred<PlayoutAdapter | null> | null>(null);
  return useMemo(
    () => ({
      source: {
        async next() {
          if (adapterRef.current || !isComingRef.current) return adapterRef.current;
          waitRef.current ??= deferred<PlayoutAdapter | null>();
          return waitRef.current.promise;
        },
      },
      isExpected() {
        isComingRef.current = true;
      },
      settled() {
        isComingRef.current = adapterRef.current !== null;
        const wait = waitRef.current;
        waitRef.current = null;
        wait?.resolve(adapterRef.current);
      },
    }),
    [adapterRef]
  );
}
