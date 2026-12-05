import { thrownToError } from '../utils/thrownToError';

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
    const thrown = thrownToError(callbackError, 'a value with no text');
    console.error('[waveform-playlist] The onReady callback threw: ' + thrown.message);
    try {
      onError?.(thrown);
    } catch (onErrorThrow) {
      console.error('[waveform-playlist] The onError callback threw:', onErrorThrow);
    }
  }
}
