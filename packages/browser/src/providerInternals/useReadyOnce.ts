/**
 * useReadyOnce
 *
 * "Ready" for `WebAudioProvider` on an arrangement (#812, QE). The
 * provider is the one owner of `isReady` and of "ready has fired".
 *
 * - `isReady` is false until an engine is attached and no source of the
 *   arrangement is pending, for the first time; from then on it is "an
 *   engine is attached" (false while a later engine is being built, true
 *   again when it is assigned, whatever is still loading then).
 * - `onReady` and the `webaudio-provider:ready` event fire ONCE per mount, at
 *   that first time: not again after a rebuild, a StrictMode remount or an
 *   `<Activity>` hide and reveal. The event's `trackCount` counts every track
 *   of the arrangement, its `duration` the loaded audio (A5).
 * - A failed source counts as settled, and is not reported through `onError`
 *   (QB). An `onReady` that throws is the app's own error: it is written to
 *   the console and given to `onError`.
 * - `canPlay` is true from that first time on, also through a later engine
 *   build (a play then waits for the engine): the built-in Play button is
 *   unavailable until it (#1203). The rule is engine's `canPlayArrangement`,
 *   which `<daw-editor>` reads too.
 * - Play does nothing before that first time (maintainer, 2026-11-15):
 *   `refusePlayBeforeFirstReady()` says so to `play()` at call time, and
 *   writes one console warning per mount in a development build (none in a
 *   production build). It queues nothing, so Play pressed
 *   during the first load never starts by itself.
 */
import { useCallback, useEffect, useInsertionEffect, useRef, useState } from 'react';
import { canPlayArrangement, type Arrangement } from '@waveform-playlist/engine';
import { useArrangementSources } from '../hooks/useArrangementSources';
import { callReadyCallback } from './callReadyCallback';

const READY_EVENT = 'webaudio-provider:ready';

const PLAY_BEFORE_READY_WARNING =
  '[waveform-playlist] play() was called before the playlist was ready and did nothing: ' +
  'playback starts once the playlist is ready. Wait for `isReady` ' +
  '(useTimeline) or the `onReady` callback before calling play().';

interface ReadyEventDetail {
  trackCount: number;
  duration: number;
}

export interface UseReadyOnceOptions {
  /** From `useEngineLifetime`: false from the start of each build until its engine is assigned. */
  isEngineAttached: boolean;
  arrangement: Arrangement;
  /** The latest committed `onReady` (QG). */
  onReadyRef: React.RefObject<(() => void) | undefined>;
  /** The latest committed `onError` (QG). */
  onErrorRef: React.RefObject<((error: Error) => void) | undefined>;
  /** The number of tracks in the arrangement, loaded or not. */
  trackCount: number;
  /** The end, in seconds, of the loaded audio. */
  duration: number;
}

export interface ReadyOnce {
  isReady: boolean;
  /** From the first ready of this mount on: a press of Play would play. */
  canPlay: boolean;
  /**
   * True when the first ready of this mount has not happened yet, so a play
   * must do nothing; warns the first time per mount, in development builds
   * only. Never changes identity.
   */
  refusePlayBeforeFirstReady: () => boolean;
}

export function useReadyOnce(options: UseReadyOnceOptions): ReadyOnce {
  const { isEngineAttached, arrangement, onReadyRef, onErrorRef, trackCount, duration } = options;
  const { pendingCount } = useArrangementSources(arrangement);
  // State, for the render; the ref, so that StrictMode's second run of the
  // effect and an <Activity> reveal do not fire again.
  const [hasBeenReady, setHasBeenReady] = useState(false);
  const firedRef = useRef(false);
  const canPlay = canPlayArrangement({
    hasBeenReady,
    engineAttached: isEngineAttached,
    pendingSources: pendingCount,
  });
  const isReady = isEngineAttached && canPlay;
  // "The first ready has happened", for play() at call time. Written where
  // React commits, so a discarded render cannot leave it true, and never
  // back to false. In an insertion effect: those run in the commit's mutation
  // phase, before every layout effect, ref callback and passive effect of the
  // same commit, so a descendant that calls play() from any of them (or from
  // onReady) on the first `isReady` is not refused. A layout effect here ran
  // after the descendants' layout effects and refused theirs.
  const firstReadyRef = useRef(false);
  const warnedPlayRef = useRef(false);
  useInsertionEffect(() => {
    if (isReady) firstReadyRef.current = true;
  }, [isReady]);

  const refusePlayBeforeFirstReady = useCallback(() => {
    if (firstReadyRef.current) return false;
    if (!warnedPlayRef.current) {
      try {
        if (process.env.NODE_ENV !== 'production') {
          warnedPlayRef.current = true;
          console.warn(PLAY_BEFORE_READY_WARNING);
        }
      } catch {
        // No `process` (no bundler): a production page.
      }
    }
    return true;
  }, []);

  useEffect(() => {
    if (!isReady || firedRef.current) return;
    firedRef.current = true;
    setHasBeenReady(true);
    const detail: ReadyEventDetail = { trackCount, duration };
    window.dispatchEvent(new CustomEvent<ReadyEventDetail>(READY_EVENT, { detail }));
    callReadyCallback(onReadyRef.current, onErrorRef.current);
  }, [isReady, trackCount, duration, onReadyRef, onErrorRef]);

  return { isReady, canPlay, refusePlayBeforeFirstReady };
}
