import { thrownToError } from './thrownToError';

/**
 * Hands an error of the playout adapter to the provider's `onAdapterError`, as
 * an `Error` (`thrownToError`), and writes it to the console, as `<daw-editor>`
 * does with `daw-error` (`operation: 'adapter'`). Called from the engine's
 * `adaptererror`, once for each change the adapter threw on, so nothing that
 * makes an edit reports it again. Nothing here throws: a throw from the app's
 * callback is logged.
 */
export function reportAdapterError(
  onAdapterError: ((error: Error) => void) | undefined,
  error: unknown
): void {
  console.error(
    '[waveform-playlist] The playout adapter failed on a change. The change stands; ' +
      'the sound may be out of step with it:',
    error
  );
  try {
    onAdapterError?.(thrownToError(error, 'The playout adapter failed'));
  } catch (callbackError) {
    console.error('[waveform-playlist] The onAdapterError callback threw:', callbackError);
  }
}
