/**
 * Calls the app's `onReady`, under both providers. A throw from it is the
 * app's bug, not the provider's: it is written to the console as an error and
 * passed to `onError`, and the provider stays ready. Nothing here throws.
 */
export function callReadyCallback(
  onReady: (() => void) | undefined,
  onError: ((error: Error) => void) | undefined
): void {
  try {
    onReady?.();
  } catch (callbackError) {
    const thrown =
      callbackError instanceof Error ? callbackError : new Error(describe(callbackError));
    console.error('[waveform-playlist] The onReady callback threw: ' + thrown.message);
    try {
      onError?.(thrown);
    } catch (onErrorThrow) {
      console.error('[waveform-playlist] The onError callback threw:', onErrorThrow);
    }
  }
}

function describe(value: unknown): string {
  try {
    return String(value);
  } catch {
    // A value with no text (`Object.create(null)`, a throwing `toString`).
    return 'a value with no text';
  }
}
