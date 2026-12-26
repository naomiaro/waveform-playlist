import { selectedTrackAfterAbsence, type TrackId } from '@waveform-playlist/core';
import { useState, useCallback, useLayoutEffect, useMemo, useRef, type RefObject } from 'react';
import type { Arrangement, EditorEngine } from '@waveform-playlist/engine';

export interface UseSelectedTrackProps {
  engineRef: RefObject<EditorEngine | null>;
  /** The selected id names one of its tracks. */
  arrangement: Arrangement;
}

export interface SelectedTrackControls {
  selectedTrackId: TrackId | null;
  setSelectedTrackId: (trackId: TrackId | null) => void;
}

/** How the use of a track's controls selects the track; see `useSelectedTrack`. */
export interface TrackUse {
  /** Select the track now. Nothing is written when it is selected already. */
  select: (trackId: TrackId) => void;
  /**
   * Select it when the event that is being handled is over, unless a track
   * (the same one included) is chosen before that.
   */
  selectAfterEvent: (trackId: TrackId) => void;
}

/**
 * The selected track id. This hook owns it (#826): the setter writes it
 * here, engine or not, and hands it to the engine there is. The provider
 * gives each new engine the value from the ref. Nothing is read back from an
 * engine.
 *
 * The id names a track of the arrangement: when a change takes that track
 * away (a removal, an undo, a redo, an abort or a new id; the change's
 * `removedTrackIds`), nothing is selected. A `setTracks` that drops the track
 * keeps the id, and so does every later change until the track is back. The
 * engine has the same rule for its own copy, core's
 * `selectedTrackAfterAbsence`. What happens while the provider is hidden in
 * an `<Activity>` is not heard: at the reveal an id that had its track at the
 * hide, or when it was chosen while hidden, and has none now is cleared,
 * whatever took the track away (the same function).
 *
 * Every choice goes through `setSelectedTrackId` or `trackUse`, and each takes
 * back the selection that waits for the end of an event: so the last choice
 * wins, also when it names the track that is selected already. A selection
 * cleared because its track is gone is nobody's choice and takes nothing back.
 */
export function useSelectedTrack({
  engineRef,
  arrangement,
}: UseSelectedTrackProps): SelectedTrackControls & {
  selectedTrackIdRef: React.RefObject<string | null>;
  trackUse: TrackUse;
} {
  const [selectedTrackId, setSelectedTrackIdState] = useState<string | null>(null);

  // The value outside render: what a new engine is given.
  const selectedTrackIdRef = useRef<string | null>(null);

  // Whether the selected id named a track when it was chosen, or at a later
  // unsubscribe. Read at the next subscribe.
  const hadTrackRef = useRef(false);

  // The selection that waits for the end of an event.
  const waiting = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const hasTrack = useCallback(
    (trackId: TrackId) => arrangement.getTracks().some((track) => track.id === trackId),
    [arrangement]
  );

  const write = useCallback(
    (trackId: TrackId | null) => {
      selectedTrackIdRef.current = trackId;
      hadTrackRef.current = trackId !== null && hasTrack(trackId);
      setSelectedTrackIdState(trackId);
      engineRef.current?.selectTrack(trackId);
    },
    [engineRef, hasTrack]
  );

  const setSelectedTrackId = useCallback(
    (trackId: TrackId | null) => {
      clearTimeout(waiting.current);
      write(trackId);
    },
    [write]
  );

  const trackUse = useMemo<TrackUse>(
    () => ({
      select: (trackId) => {
        clearTimeout(waiting.current);
        if (trackId !== selectedTrackIdRef.current) write(trackId);
      },
      selectAfterEvent: (trackId) => {
        clearTimeout(waiting.current);
        if (trackId === selectedTrackIdRef.current) return;
        waiting.current = setTimeout(() => {
          // A handler that removed the track leaves nothing selected, as the
          // remove button does: the press selects, and the removal clears it.
          write(hasTrack(trackId) ? trackId : null);
        });
      },
    }),
    [hasTrack, write]
  );

  // A layout effect: a child's effect that selects a track at the mount and
  // drops it with `setTracks` is heard, and is not taken for a reveal.
  useLayoutEffect(() => {
    // A reveal: the track may have gone while nothing was heard.
    const shown = selectedTrackIdRef.current;
    if (selectedTrackAfterAbsence(shown, hadTrackRef.current, hasTrack) !== shown) write(null);

    const unsubscribe = arrangement.subscribe((change) => {
      const selected = selectedTrackIdRef.current;
      if (selected === null) return;
      // An arrangement made by an older copy of the engine package may say
      // nothing about the change: then every change is looked at.
      const isTaken =
        change?.type === undefined || (change.removedTrackIds?.includes(selected) ?? false);
      if (!isTaken) return;
      // Not taken when an app's answer to this change, made before this was
      // told, brought the track back: the engine, told before the app, has
      // cleared its copy.
      const next = selectedTrackAfterAbsence(selected, isTaken, hasTrack);
      if (next === null) write(null);
      else engineRef.current?.selectTrack(next);
    });
    return () => {
      unsubscribe();
      const selected = selectedTrackIdRef.current;
      hadTrackRef.current = selected !== null && hasTrack(selected);
    };
  }, [arrangement, engineRef, hasTrack, write]);

  return {
    selectedTrackId,
    setSelectedTrackId,
    selectedTrackIdRef,
    trackUse,
  };
}
