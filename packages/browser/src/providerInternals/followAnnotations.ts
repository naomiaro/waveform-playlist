import type { AnnotationData, AnnotationLookup } from '@waveform-playlist/core';

export interface FollowAnnotationsOptions {
  annotations: readonly AnnotationData[];
  lookup: AnnotationLookup<AnnotationData>;
  /** Playback position of this frame, in seconds. */
  time: number;
  /** The annotation shown as playing before this frame. */
  playingId: string | null;
  /**
   * Where a play of an annotation (a click on it, Enter, with continuous play
   * off) ends, in seconds. `null` for every other play, which no annotation
   * cuts.
   */
  endsAt: number | null;
  setPlayingAnnotationId: (id: string | null) => void;
}

/**
 * The annotation step of a provider's animation loop, once per frame. It
 * moves the playing highlight to the annotation the playhead is in and never
 * touches the selection, which is the user's.
 *
 * Returns true when a play of an annotation has reached its end (`endsAt`)
 * and playback must stop. What "stop" does (where the cursor goes) is the
 * provider's, and so is clearing the highlight then: on that frame it is left
 * where it is, so it does not move on to the next annotation first.
 */
export function followAnnotations({
  annotations,
  lookup,
  time,
  playingId,
  endsAt,
  setPlayingAnnotationId,
}: FollowAnnotationsOptions): boolean {
  if (endsAt !== null && time >= endsAt) return true;
  const current = lookup.atTime(annotations, time)?.id ?? null;
  if (current !== playingId) setPlayingAnnotationId(current);
  return false;
}
