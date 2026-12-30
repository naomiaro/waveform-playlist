/**
 * `WebAudioProvider`'s side of a running take (#1294). The arrangement holds
 * the take; this hook joins it to the provider's playback, both ways:
 *
 * - the arrangement is told whether the provider plays, and where: a take
 *   starts at rest, at the cursor (maintainer);
 * - while a take runs nothing moves the playhead (`holdsPlayhead()`), and when
 *   the last one ends, for whatever reason, the playback that runs with it
 *   stops (`takesChanged`). `pause()` and `stop()` end the takes: core's play
 *   state asks for it (#1341).
 */
import { useCallback, useLayoutEffect, useRef, useSyncExternalStore } from 'react';
import type { Timebase } from '@waveform-playlist/core';
import { attachPlayback, playStateChanged } from '@waveform-playlist/engine';
import type { Arrangement } from '@waveform-playlist/engine';

/** The provider's playback, as the arrangement's takes see it. */
export interface PlaybackOfProvider {
  /** Also true for a play that waits for an engine or the audio context. */
  isPlayingOrStarting(): boolean;
  /** Told after every change of the play state; the same function on every render. */
  subscribe(listener: () => void): () => void;
  /** The playback position, or the resting cursor. */
  position(): number;
  /** The rate the provider counts samples at (`useAudioSettings().sampleRate`). */
  sampleRate: number;
  /** The zoom a take's peaks are made for: whole samples to a peak. */
  samplesPerPixel: number;
  /** What places the clips of an audio track without a `timebase`: what the timeline spaces evenly. */
  audioTimebase: Timebase;
  /** The first take begins, or the last one has ended. */
  takesChanged(isTakeRunning: boolean): void;
  /** The tempo has changed, at rest: the cursor and the selection go where `moved` says. */
  followTempo(moved: (seconds: number) => number): void;
}

export function useRunningTake(arrangement: Arrangement, playback: PlaybackOfProvider) {
  const playbackRef = useRef(playback);
  useLayoutEffect(() => {
    playbackRef.current = playback;
  });
  const holdsPlayhead = useCallback(() => arrangement.takes.length > 0, [arrangement]);

  useLayoutEffect(
    () =>
      attachPlayback(arrangement, {
        isPlaying: () => playbackRef.current.isPlayingOrStarting(),
        position: () => playbackRef.current.position(),
        sampleRate: () => playbackRef.current.sampleRate,
        samplesPerPixel: () => playbackRef.current.samplesPerPixel,
        audioTimebase: () => playbackRef.current.audioTimebase,
        followTempo: (moved) => playbackRef.current.followTempo(moved),
      }),
    [arrangement]
  );

  // An undo that brings back another tempo is there at rest only.
  const { subscribe: subscribePlayback } = playback;
  useLayoutEffect(
    () => subscribePlayback(() => playStateChanged(arrangement)),
    [arrangement, subscribePlayback]
  );

  useLayoutEffect(() => {
    let held = holdsPlayhead();
    return arrangement.subscribe(() => {
      const holds = holdsPlayhead();
      if (holds === held) return;
      held = holds;
      playbackRef.current.takesChanged(holds);
    });
  }, [arrangement, holdsPlayhead]);

  const subscribe = useCallback(
    (listener: () => void) => arrangement.subscribe(listener),
    [arrangement]
  );
  const isTakeRunning = useSyncExternalStore(subscribe, holdsPlayhead, holdsPlayhead);

  return { holdsPlayhead, isTakeRunning };
}
