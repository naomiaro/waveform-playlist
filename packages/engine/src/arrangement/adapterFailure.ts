/**
 * A playout adapter that throws after the arrangement made a change. The
 * arrangement tells its listeners once a change is made, and throws the first
 * listener's error to the caller after every listener has heard; the engine's
 * listener throws when its adapter does. So a call can throw and still have
 * made its change. Both editors tell that apart from a refusal with
 * `callPastAdapter`: the change stands, and the error is reported:
 * `<daw-editor>` sends `daw-error` (`operation: 'adapter'`), the React
 * provider calls `onAdapterError`, from the engine's `adaptererror`.
 */
import type { Arrangement } from './types';

/** The adapter's (a listener's) error of a change that stands. */
export interface AdapterFailure {
  readonly error: unknown;
}

/**
 * Run one arrangement call. A throw after either of the arrangement's version
 * counters moved is the adapter's: the change stands and the error is
 * returned. A throw that changed nothing is the arrangement refusing the call:
 * it is rethrown. Null when nothing threw.
 */
export function callPastAdapter(
  arrangement: Pick<Arrangement, 'tracksVersion' | 'mixerVersion'>,
  call: () => void
): AdapterFailure | null {
  const tracksVersion = arrangement.tracksVersion;
  const mixerVersion = arrangement.mixerVersion;
  try {
    call();
  } catch (error) {
    if (arrangement.tracksVersion === tracksVersion && arrangement.mixerVersion === mixerVersion) {
      throw error;
    }
    return { error };
  }
  return null;
}
