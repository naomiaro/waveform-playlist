import { useCallback, useMemo, useRef, useState } from 'react';
import type { RefObject } from 'react';

/**
 * Where playback is: `stopped` (no play begun, or after a stop or a play
 * that ended), `playing`, or `paused` (a running play was paused and has not
 * been stopped). One value, so `isPlaying` and "paused" can never disagree.
 */
export type PlaybackPhase = 'stopped' | 'playing' | 'paused';

export interface PlaybackPhaseState {
  phase: PlaybackPhase;
  /** `phase === 'playing'`: the provider's `isPlaying`. */
  isPlaying: boolean;
  /**
   * The same, as it is now: written with the state, never by a render, so a
   * seek or a selection in the tick of a pause does not start the audio again.
   */
  isPlayingRef: Readonly<RefObject<boolean>>;
  /** `true` → `playing`; `false` → `stopped` (every end of playback but a pause). */
  setIsPlaying: (playing: boolean) => void;
  /**
   * A pause: `playing` becomes `paused`. A pause while stopped stays stopped
   * and one while paused changes nothing.
   */
  markPaused: () => void;
  /**
   * A running play ends (`stopped`) and a pause is kept: `<MediaElementProvider>`
   * replacing its player for the same audio (#726).
   */
  endPlayKeepingPause: () => void;
}

/**
 * The provider's playback phase (#726), owned by each provider: the
 * `isPlaying` it publishes is derived from it, and `<StopButton />` reads
 * it through the internal `PlaybackPhaseContext` (Stop is available while
 * paused, unavailable while stopped).
 */
export function usePlaybackPhase(): PlaybackPhaseState {
  const [phase, setPhase] = useState<PlaybackPhase>('stopped');
  const isPlayingRef = useRef(false);
  const setIsPlaying = useCallback((playing: boolean) => {
    isPlayingRef.current = playing;
    setPhase(playing ? 'playing' : 'stopped');
  }, []);
  const markPaused = useCallback(() => {
    isPlayingRef.current = false;
    setPhase((previous) => (previous === 'playing' ? 'paused' : previous));
  }, []);
  const endPlayKeepingPause = useCallback(() => {
    isPlayingRef.current = false;
    setPhase((previous) => (previous === 'playing' ? 'stopped' : previous));
  }, []);
  return useMemo(
    () => ({
      phase,
      isPlaying: phase === 'playing',
      isPlayingRef,
      setIsPlaying,
      markPaused,
      endPlayKeepingPause,
    }),
    [phase, setIsPlaying, markPaused, endPlayKeepingPause]
  );
}
