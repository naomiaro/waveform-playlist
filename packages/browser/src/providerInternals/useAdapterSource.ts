import { useMemo, useRef } from 'react';
import type { Arrangement, EditorEngine, PlayoutAdapter } from '@waveform-playlist/engine';
import type { PlayoutAdapterSource } from '../contexts/providerContexts';
import { deferred, type Deferred } from '../utils/deferred';
import { engineTempo } from './engineTempo';

export interface AdapterSource {
  /** What `PlayoutAdapterContext` gives to the WAV export and to the annotation edits. */
  readonly source: PlayoutAdapterSource;
  /** An engine is being built, or may be. */
  isExpected(): void;
  /** `adapterRef` holds the adapter of the new engine, or null: none is coming. */
  settled(): void;
  /** The engine in place is about to be disposed. */
  leaves(): void;
  /**
   * The effects of the editor were cleaned up. A wait ends when no other build
   * follows at once: StrictMode runs the effects again, an unmount does not.
   */
  left(): void;
}

/**
 * The playout adapter for a reader that can wait for it (the WAV export, #759):
 * an export asked for while an engine is being built gets the one it brings,
 * as a play does. Keeps its identity: another arrangement is another mount.
 */
export function useAdapterSource(
  adapterRef: React.RefObject<PlayoutAdapter | null>,
  engineRef: React.RefObject<EditorEngine | null>,
  arrangement: Arrangement
): AdapterSource {
  // True before the first build too: its effect has not run yet.
  const isComingRef = useRef(true);
  // Which `isExpected()` was the last.
  const expectedRef = useRef(0);
  const waitRef = useRef<Deferred<PlayoutAdapter | null> | null>(null);
  const leavesRef = useRef<ReadonlySet<{ listener: () => void }>>(new Set());
  return useMemo(() => {
    const settled = () => {
      isComingRef.current = false;
      const wait = waitRef.current;
      waitRef.current = null;
      wait?.resolve(adapterRef.current);
    };
    return {
      source: {
        async next() {
          if (!isComingRef.current) return adapterRef.current;
          waitRef.current ??= deferred<PlayoutAdapter | null>();
          return waitRef.current.promise;
        },
        onLeaves(listener) {
          const entry = { listener };
          leavesRef.current = new Set([...leavesRef.current, entry]);
          return () => {
            leavesRef.current = new Set([...leavesRef.current].filter((e) => e !== entry));
          };
        },
        tempo: () =>
          engineRef.current === null ? null : engineTempo(engineRef.current, arrangement),
      },
      isExpected() {
        isComingRef.current = true;
        expectedRef.current += 1;
      },
      settled,
      leaves() {
        for (const { listener } of leavesRef.current) {
          // It runs in an effect cleanup, before the disposal: neither may be stopped.
          try {
            listener();
          } catch (error) {
            console.warn('[waveform-playlist] Error as the engine was leaving:', error);
          }
        }
      },
      left() {
        const expected = expectedRef.current;
        queueMicrotask(() => {
          if (expectedRef.current === expected) settled();
        });
      },
    };
  }, [adapterRef, engineRef, arrangement]);
}
