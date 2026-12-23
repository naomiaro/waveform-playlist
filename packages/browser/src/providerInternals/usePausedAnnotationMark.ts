import { useLayoutEffect } from 'react';
import type { AnnotationData, AnnotationLookup } from '@waveform-playlist/core';
import type { PlaybackPhase } from './usePlaybackPhase';

export interface PausedAnnotationMarkOptions {
  phase: PlaybackPhase;
  /** The cursor, in seconds (the provider's state, not its ref). */
  currentTime: number;
  annotations: readonly AnnotationData[];
  lookup: AnnotationLookup<AnnotationData>;
  setPlayingAnnotationId: (id: string | null) => void;
}

/**
 * While playback is paused the playing mark follows the cursor (#1084,
 * maintainer; `<daw-editor>` too): a seek, a selection or an edit of the
 * annotations puts it on the annotation the cursor is in, by the lookup a
 * frame of a running play uses, and on none in a gap. While playing, the
 * frames write it; stopped, there is none. A layout effect, so that no paint
 * shows the cursor with the old mark.
 */
export function usePausedAnnotationMark({
  phase,
  currentTime,
  annotations,
  lookup,
  setPlayingAnnotationId,
}: PausedAnnotationMarkOptions): void {
  useLayoutEffect(() => {
    if (phase !== 'paused') return;
    setPlayingAnnotationId(lookup.atTime(annotations, currentTime)?.id ?? null);
  }, [phase, currentTime, annotations, lookup, setPlayingAnnotationId]);
}
