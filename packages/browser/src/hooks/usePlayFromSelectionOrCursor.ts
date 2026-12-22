import { useCallback, useLayoutEffect, useRef } from 'react';
import { selectionOrCursorPlay } from '@waveform-playlist/core';
import {
  usePlaybackControls,
  useSelection,
  usePlaybackRefs,
  useLoopOptional,
  usePlaybackPhaseContext,
} from '../contexts/providerContexts';

/**
 * The one way playback is started by the built-in controls, so the Play button
 * and the Space shortcut cannot drift apart (core's `selectionOrCursorPlay`,
 * `<daw-editor>`'s too):
 *
 * - a highlighted selection, with looping off: play the selection, then stop.
 *   If the cursor is inside the selection (playback was paused there), resume
 *   from the cursor to the selection's end instead of starting over;
 * - otherwise: play from the cursor. With looping on, the transport's own loop
 *   handles the boundaries;
 * - while a take is starting: play from the cursor, where it records (#1294).
 *
 * The returned function keeps its identity; it reads the latest selection and
 * loop state when it is called.
 */
export function usePlayFromSelectionOrCursor(): () => Promise<void> {
  const { currentTimeRef } = usePlaybackRefs();
  const { selectionStart, selectionEnd } = useSelection();
  // No loop under the MediaElement provider.
  const isLoopEnabled = useLoopOptional()?.isLoopEnabled ?? false;
  const { play } = usePlaybackControls();
  const isTakeRunning = usePlaybackPhaseContext().takePhase !== null;

  // Written in a LAYOUT effect, so a press right after a commit reads that
  // commit's selection: for an update that is not a discrete event, passive
  // effects run after paint (#895, as in useKeyboardShortcuts).
  const latest = useRef({ selectionStart, selectionEnd, isLoopEnabled, isTakeRunning });
  useLayoutEffect(() => {
    latest.current = { selectionStart, selectionEnd, isLoopEnabled, isTakeRunning };
  });

  return useCallback(async () => {
    const { isLoopEnabled, isTakeRunning, ...selection } = latest.current;
    if (isTakeRunning) return play();
    const { start, end } = selectionOrCursorPlay({
      ...selection,
      cursor: currentTimeRef.current,
      isLooping: isLoopEnabled,
    });
    if (end === undefined) await play(start);
    else await play(start, end - start);
  }, [play, currentTimeRef]);
}
