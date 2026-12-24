import type { TrackId } from '@waveform-playlist/core';

/**
 * The error for a take the arrangement refused at the end (its track's kind
 * changed during the take): says the recorded audio is lost, and keeps the
 * arrangement's error as `cause`. Whether a take may start is engine's
 * `takeRefusal`, shared with dawcore.
 */
export function takeNotSaved(trackId: TrackId, refusal: unknown): Error {
  const cause = refusal instanceof Error ? refusal : new Error(String(refusal));
  return Object.assign(
    new Error(
      `Recording completed but the take could not be saved on track "${trackId}": ` + cause.message
    ),
    { cause }
  );
}
