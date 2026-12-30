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
 * - `onReady` and the `webaudio-provider:ready` event fire once per mount for
 *   each arrangement the provider plays (maintainer, #1203), when an engine
 *   is attached to it and it can play: again after a change of the
 *   `arrangement` prop to one not announced by this mount, and on a mount on
 *   an arrangement that was ready already; not again after a rebuild, a
 *   StrictMode remount, an `<Activity>` hide and reveal, or a change back to
 *   an arrangement this mount announced. `<daw-editor>`'s `daw-ready` follows
 *   the same rule, per element. The event's `trackCount` counts every track
 *   of the arrangement, its `duration` the loaded audio (A5).
 * - A failed source counts as settled, and is not reported through `onError`
 *   (QB). An `onReady` that throws is the app's own error: it is written to
 *   the console and given to `onError`.
 * - `canPlay` is the arrangement's own (`arrangement.sources`' `canPlay`,
 *   #1203): false until its first ready, true from then on, also through a
 *   later engine build (a play then waits for the engine) and a remount on
 *   the same arrangement. The built-in Play button is unavailable until it.
 *   `<daw-editor>` and a recording read the same value.
 * - Play does nothing before that first time (maintainer, 2026-11-15):
 *   `refusePlayBeforeFirstReady()` reads the arrangement at call time, and
 *   writes one console warning per mount in a development build (none in a
 *   production build). It queues nothing, so Play pressed
 *   during the first load never starts by itself.
 */
import { useCallback, useEffect, useRef } from 'react';
import type { Arrangement } from '@waveform-playlist/engine';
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
  /**
   * The arrangements announced by this mount of the provider: owned by the
   * outer `WebAudioProvider`, above the key that mounts everything below it
   * again for each arrangement.
   */
  announced: WeakSet<Arrangement>;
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
  /** From the arrangement's first ready on: a press of Play would play. */
  canPlay: boolean;
  /**
   * True when the arrangement's first ready has not happened yet, so a play
   * must do nothing; warns the first time per mount, in development builds
   * only. Changes identity only with the arrangement.
   */
  refusePlayBeforeFirstReady: () => boolean;
}

export function useReadyOnce(options: UseReadyOnceOptions): ReadyOnce {
  const { isEngineAttached, arrangement, announced, onReadyRef, onErrorRef, trackCount, duration } =
    options;
  const { canPlay } = useArrangementSources(arrangement);
  const isReady = isEngineAttached && canPlay;
  const warnedPlayRef = useRef(false);

  // Read at call time, from the arrangement: a descendant that plays from a
  // layout effect or `onReady` on the first `isReady` finds it true already.
  const refusePlayBeforeFirstReady = useCallback(() => {
    if (arrangement.canPlay) return false;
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
  }, [arrangement]);

  useEffect(() => {
    if (!isReady) return;
    // StrictMode's second run of the effect and an <Activity> reveal find
    // the arrangement announced already.
    if (announced.has(arrangement)) return;
    announced.add(arrangement);
    const detail: ReadyEventDetail = { trackCount, duration };
    window.dispatchEvent(new CustomEvent<ReadyEventDetail>(READY_EVENT, { detail }));
    callReadyCallback(onReadyRef.current, onErrorRef.current);
  }, [isReady, arrangement, announced, trackCount, duration, onReadyRef, onErrorRef]);

  return { isReady, canPlay, refusePlayBeforeFirstReady };
}
