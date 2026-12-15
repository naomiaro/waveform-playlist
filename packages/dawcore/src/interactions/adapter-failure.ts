/**
 * A playout adapter that throws after the arrangement made a change (#1130,
 * #1224). The arrangement tells its listeners once the change is made, and
 * throws the first listener's error to the caller after every listener has
 * heard (the engine's listener throws when its adapter does). The change
 * stands, and the editor reports the error with `daw-error`
 * (`operation: 'adapter'`).
 */
import type { Arrangement } from '@waveform-playlist/engine';

/** The adapter's error of a change that stands. */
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
