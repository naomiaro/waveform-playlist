/**
 * `WebAudioProvider`'s side of a running take (#1294): the arrangement holds
 * the take, engine's `TakeTransport` decides what Play, Pause and Stop do to
 * it, and this hook joins the two to the provider's playback. While a take
 * runs (`holdsPlayhead()`) nothing moves the playhead (maintainer).
 */
import { useCallback, useEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import { TakeTransport } from '@waveform-playlist/engine';
import type { Arrangement } from '@waveform-playlist/engine';

/** What Play and Pause show of the running takes: `recording` while one captures. */
export type RunningTakePhase = 'starting' | 'recording' | 'paused';

const readTakePhase = (arrangement: Arrangement): RunningTakePhase | null => {
  const phases = arrangement.takes.map((take) => take.phase.getSnapshot());
  if (phases.includes('recording')) return 'recording';
  if (phases.includes('paused')) return 'paused';
  return phases.length > 0 ? 'starting' : null;
};

/** The provider's playback without a take. */
export interface PlaybackOfProvider {
  /** Also true for a play that waits for an engine or the audio context. */
  isPlayingOrWaiting(): boolean;
  /** Go on from the cursor; a Stop still returns to where that play began. */
  goOn(): void;
  pause(): void;
  stop(): void;
  /** A take begins while nothing plays: a Stop returns to the cursor. */
  restAtCursor(): void;
}

export function useTakeTransport(
  arrangement: Arrangement,
  playbackRef: Readonly<React.RefObject<PlaybackOfProvider>>
) {
  // True while the engine's own pause, play or stop is followed: the engine
  // has done it, so only the take is left to act on.
  const followingRef = useRef(false);
  const transport = useMemo(() => {
    const unlessFollowing = (act: () => void) => () => {
      if (!followingRef.current) act();
    };
    return new TakeTransport({
      takes: () => arrangement.takes,
      isPlaying: () => playbackRef.current.isPlayingOrWaiting(),
      play: unlessFollowing(() => playbackRef.current.goOn()),
      pause: unlessFollowing(() => playbackRef.current.pause()),
      stop: unlessFollowing(() => playbackRef.current.stop()),
    });
  }, [arrangement, playbackRef]);

  /** The engine paused, played or stopped by itself or by the app's own call on it. */
  const followEngine = useCallback(
    (what: 'pause' | 'resume' | 'stop') => {
      followingRef.current = true;
      try {
        transport[what]();
      } finally {
        followingRef.current = false;
      }
    },
    [transport]
  );

  const holdsPlayhead = useCallback(() => arrangement.takes.length > 0, [arrangement]);

  useEffect(() => {
    let held = arrangement.takes.length > 0;
    return arrangement.subscribe(() => {
      const holds = arrangement.takes.length > 0;
      const begins = holds && !held;
      held = holds;
      if (begins && !playbackRef.current.isPlayingOrWaiting()) playbackRef.current.restAtCursor();
    });
  }, [arrangement, playbackRef]);

  const subscribe = useCallback(
    (listener: () => void) => arrangement.subscribe(listener),
    [arrangement]
  );
  const getPhase = useCallback(() => readTakePhase(arrangement), [arrangement]);
  const takePhase = useSyncExternalStore(subscribe, getPhase, getPhase);
  const toggleTake = useCallback(() => transport.toggle(), [transport]);

  return { transport, followEngine, holdsPlayhead, takePhase, toggleTake };
}
