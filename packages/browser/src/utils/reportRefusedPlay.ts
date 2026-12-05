/**
 * Reports a play the engine or the browser refused, under both providers:
 * a console warning, then the provider's `onError` with the refusal itself
 * (the adapter's or the browser's error; a value that is not an `Error` is
 * wrapped in one). The caller has already ended the play, so `onError` sees
 * the transport stopped.
 *
 * A throw from `onError` is logged and goes no further. The callers are
 * `catch` blocks, effect `.catch` handlers and the player's event listeners,
 * where it would reject a `play()` that has already ended, or break the
 * player's event delivery.
 */
export function reportRefusedPlay(
  onError: ((err: Error) => void) | undefined,
  refusal: unknown
): void {
  console.warn('[waveform-playlist] Playback failed to start:', refusal);
  if (!onError) return;
  const error = refusal instanceof Error ? refusal : new Error(String(refusal));
  try {
    onError(error);
  } catch (callbackError) {
    console.error('[waveform-playlist] The onError callback threw:', callbackError);
  }
}
