/**
 * Dynamic loader for the optional '@dawcore/wam' peer (the @dawcore/midi
 * loadMidiImpl pattern). Keeps WAM hosting out of the bundle for consumers
 * that never use it; `import type` from '@dawcore/wam' elsewhere is fine
 * (erased at runtime).
 */
import { installCommand } from '../utils/installCommand';

export type WamModule = typeof import('@dawcore/wam');

export async function loadWamModule(): Promise<WamModule> {
  // `.catch` rather than try/catch: esbuild then leaves an import it cannot
  // resolve to fail here at run time instead of failing the app's build.
  return import('@dawcore/wam').catch((err: unknown) => {
    const detail = err instanceof Error ? err.message : String(err);
    throw new Error(
      "[waveform-playlist] WAM plugin support requires the optional '@dawcore/wam' package.\n" +
        'Install it with: ' +
        installCommand('@dawcore/wam') +
        '\n' +
        'Original error: ' +
        detail
    );
  });
}
