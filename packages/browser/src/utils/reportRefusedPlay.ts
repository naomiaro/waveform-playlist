/**
 * Reports a play the engine or the browser refused, under both providers:
 * a console warning, then the provider's `onPlayRefused` with the refusal
 * itself (the adapter's or the browser's error; a value that is not an
 * `Error` is wrapped in one). Not `onError`: that one reports a provider that
 * cannot work, and a refused play can be tried again (maintainer). The caller
 * has already ended the play, so the callback sees the transport stopped.
 *
 * A throw from `onPlayRefused` is logged and goes no further. The callers are
 * `catch` blocks, effect `.catch` handlers and the player's event listeners,
 * where it would reject a `play()` that has already ended, or break the
 * player's event delivery.
 */
export function reportRefusedPlay(
  onPlayRefused: ((error: Error) => void) | undefined,
  refusal: unknown
): void {
  console.warn('[waveform-playlist] Playback failed to start:', refusal);
  if (!onPlayRefused) return;
  const error = refusal instanceof Error ? refusal : new Error(String(refusal));
  try {
    onPlayRefused(error);
  } catch (callbackError) {
    console.error('[waveform-playlist] The onPlayRefused callback threw:', callbackError);
  }
}
