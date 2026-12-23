/**
 * `WebAudioProvider`'s side of a running take (#1294). The arrangement holds
 * the take; this hook joins it to the provider's playback, both ways:
 *
 * - the arrangement is told whether the provider plays, and where: a take
 *   starts at rest, at the cursor (maintainer);
 * - while a take runs nothing moves the playhead (`holdsPlayhead()`), and when
 *   the last one ends, for whatever reason, the playback that runs with it
 *   stops. `pause()` and `stop()` end the takes (engine's `endTakes`).
 */
import { useCallback, useLayoutEffect, useSyncExternalStore } from 'react';
import { attachPlayback } from '@waveform-playlist/engine';
import type { Arrangement } from '@waveform-playlist/engine';

/** The provider's playback, as the arrangement's takes see it. */
export interface PlaybackOfProvider {
  /** Also true for a play that waits for an engine or the audio context. */
  isPlayingOrWaiting(): boolean;
  /** The playback position, or the resting cursor. */
  position(): number;
  /** The rate the provider counts samples at (`useAudioSettings().sampleRate`). */
  sampleRate(): number;
  /** Its zoom (`useZoom().samplesPerPixel`). */
  samplesPerPixel(): number;
  stop(): void;
  /** A take begins: a Stop returns to the cursor. */
  restAtCursor(): void;
}

export function useRunningTake(
  arrangement: Arrangement,
  playbackRef: Readonly<React.RefObject<PlaybackOfProvider>>
) {
  const holdsPlayhead = useCallback(() => arrangement.takes.length > 0, [arrangement]);

  useLayoutEffect(
    () =>
      attachPlayback(arrangement, {
        isPlaying: () => playbackRef.current.isPlayingOrWaiting(),
        position: () => playbackRef.current.position(),
        sampleRate: () => playbackRef.current.sampleRate(),
        samplesPerPixel: () => playbackRef.current.samplesPerPixel(),
      }),
    [arrangement, playbackRef]
  );

  useLayoutEffect(() => {
    let held = holdsPlayhead();
    return arrangement.subscribe(() => {
      const holds = holdsPlayhead();
      if (holds === held) return;
      held = holds;
      if (holds) playbackRef.current.restAtCursor();
      else if (playbackRef.current.isPlayingOrWaiting()) playbackRef.current.stop();
    });
  }, [arrangement, holdsPlayhead, playbackRef]);

  const subscribe = useCallback(
    (listener: () => void) => arrangement.subscribe(listener),
    [arrangement]
  );
  const isTakeRunning = useSyncExternalStore(subscribe, holdsPlayhead, holdsPlayhead);

  return { holdsPlayhead, isTakeRunning };
}
