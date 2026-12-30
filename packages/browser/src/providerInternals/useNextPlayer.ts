import { useMemo, useRef } from 'react';
import { deferred, type Deferred } from '../utils/deferred';

export interface NextPlayer<T> {
  /**
   * The player in place, or the next one that arrives while there is none or
   * this one leaves. Rejects when the last build failed: none is coming then.
   */
  next(): Promise<T>;
  /** The player in place is about to go, or (false) it has gone. */
  leaves(isLeaving: boolean): void;
  /** One is being built, or may be. */
  isExpected(): void;
  /** Called with a player that `playerRef` already holds. */
  arrived(player: T): void;
  /** A wait is dropped and not rejected: `playerFailed` ends the play that waited. */
  failed(): void;
}

/**
 * What a provider's play waits for (#675, #1341): an engine or a media player
 * that is still being built, or the one after the one being replaced. Keeps
 * its identity.
 */
export function useNextPlayer<T>(playerRef: React.RefObject<T | null>): NextPlayer<T> {
  const arrivalRef = useRef<Deferred<T> | null>(null);
  const isLeavingRef = useRef(false);
  const hasFailedRef = useRef(false);
  return useMemo(
    () => ({
      async next() {
        if (playerRef.current && !isLeavingRef.current) return playerRef.current;
        if (hasFailedRef.current) throw new Error('There is no player to play with.');
        arrivalRef.current ??= deferred<T>();
        return arrivalRef.current.promise;
      },
      leaves(isLeaving) {
        isLeavingRef.current = isLeaving;
      },
      isExpected() {
        hasFailedRef.current = false;
      },
      arrived(player) {
        const arrival = arrivalRef.current;
        arrivalRef.current = null;
        arrival?.resolve(player);
      },
      failed() {
        hasFailedRef.current = true;
        arrivalRef.current = null;
      },
    }),
    [playerRef]
  );
}
