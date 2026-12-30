import { callPastAdapter } from '@waveform-playlist/engine';
import type { Arrangement } from '@waveform-playlist/engine';

/**
 * The editor's `_editPastAdapter` for a mock host: a refused edit is thrown,
 * one the adapter threw on stands and its error goes to `report`.
 */
export function editPastAdapter(
  arrangement: Pick<Arrangement, 'tracksVersion' | 'mixerVersion'>,
  report: (error: unknown) => void
): (edit: () => void) => void {
  return (edit) => {
    const failure = callPastAdapter(arrangement, edit);
    if (failure) report(failure.error);
  };
}
