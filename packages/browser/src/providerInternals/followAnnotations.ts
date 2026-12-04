import type { AnnotationData, AnnotationLookup } from '@waveform-playlist/core';

export interface FollowAnnotationsOptions {
  annotations: readonly AnnotationData[];
  lookup: AnnotationLookup<AnnotationData>;
  /** Playback position of this frame, in seconds. */
  time: number;
  /** The annotation shown as playing before this frame. */
  playingId: string | null;
  /**
   * The annotation this play ends with: the one that was played (a click on
   * it, Enter) with continuous play off. `null` for every other play, which
   * no annotation cuts.
   */
  endsWithId: string | null;
  setPlayingAnnotationId: (id: string | null) => void;
}

/**
 * The annotation step of a provider's animation loop, once per frame. It
 * moves the playing highlight to the annotation the playhead is in and never
 * touches the selection, which is the user's.
 *
 * Returns true when the annotation this play ends with has played to its end
 * and playback must stop. What "stop" does (where the cursor goes) is the
 * provider's, and so is clearing the highlight then: on that frame it is left
 * where it is, so it does not move on to the next annotation first.
 */
export function followAnnotations({
  annotations,
  lookup,
  time,
  playingId,
  endsWithId,
  setPlayingAnnotationId,
}: FollowAnnotationsOptions): boolean {
  if (endsWithId !== null) {
    const last = lookup.byId(annotations, endsWithId);
    if (last !== undefined && time >= last.end) return true;
  }
  const current = lookup.atTime(annotations, time)?.id ?? null;
  if (current !== playingId) setPlayingAnnotationId(current);
  return false;
}
