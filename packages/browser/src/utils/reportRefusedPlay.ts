/**
 * Hands a play the engine or the browser refused to the provider's
 * `onPlayRefused`, under both providers, as an `Error`: the refusal itself
 * when it is one, else an `Error` whose message is the refusal as text (or a
 * fixed message for a value that has no text). Not `onError`: that one reports
 * a failure of the provider itself, and a refused play can be tried again
 * (maintainer). The caller has already ended the play in the provider's own
 * state, so a `play()` from the callback starts a new play; the `isPlaying`
 * that components read turns false with the next render.
 *
 * The caller writes its own warning (the MediaElement player warns for a
 * refusal it reports). Nothing here throws: a throw from `onPlayRefused` is
 * logged. Its callers are `catch` blocks, `.catch` handlers and the player's
 * listeners, where a throw would escape a `setSelection`, reject an ended
 * `play()` or become an unhandled rejection.
 */
export function reportRefusedPlay(
  onPlayRefused: ((error: Error) => void) | undefined,
  refusal: unknown
): void {
  if (!onPlayRefused) return;
  try {
    onPlayRefused(refusal instanceof Error ? refusal : new Error(describe(refusal)));
  } catch (callbackError) {
    console.error('[waveform-playlist] The onPlayRefused callback threw:', callbackError);
  }
}

function describe(refusal: unknown): string {
  try {
    return String(refusal);
  } catch {
    // A value with no text (`Object.create(null)`, a throwing `toString`).
    return 'Playback was refused';
  }
}
