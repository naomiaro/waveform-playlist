import type { MediaElementPlayout } from '@waveform-playlist/media-element-playout';
import { installCommand } from '../utils/installCommand';

/** Options for {@link resolveMediaElementPlayout}. */
export interface ResolveMediaElementPlayoutOptions {
  /** Consumer-supplied factory. When present, the default engine is never imported. */
  createPlayout?: () => MediaElementPlayout;
  /** The playback rate the default engine is built at, read when it is built
   *  (after the engine's import), so a speed chosen while it loads is the one
   *  it is built at, as `<daw-player>` builds its audio element at the speed
   *  it has when `src` is set. */
  playbackRate?: () => number;
  /** Whether to preserve pitch on rate change (default engine only). */
  preservesPitch?: boolean;
}

// Built when thrown, so a bundler can drop it with the code that throws it.
const installHint = (): string =>
  '@waveform-playlist/media-element-playout is required for the default MediaElement engine. ' +
  'Install with: ' +
  installCommand('@waveform-playlist/media-element-playout') +
  ' — or pass a custom `createPlayout`.';

/**
 * Resolve a MediaElement playout. With `createPlayout`, returns its result and
 * never imports the default engine. Otherwise dynamically imports
 * `@waveform-playlist/media-element-playout`, rethrowing a friendly install hint
 * (and console.warn-ing the original error) when the optional peer is absent.
 */
export async function resolveMediaElementPlayout(
  opts: ResolveMediaElementPlayoutOptions
): Promise<MediaElementPlayout> {
  if (opts.createPlayout) {
    return opts.createPlayout();
  }

  // `.catch` rather than try/catch: esbuild then leaves an import it cannot
  // resolve to fail here at run time instead of failing the app's build.
  const mod = await import('@waveform-playlist/media-element-playout').catch(
    (originalErr: unknown) => {
      console.warn(
        '[waveform-playlist] @waveform-playlist/media-element-playout dynamic import failed: ' +
          String(originalErr)
      );
      throw new Error(installHint());
    }
  );

  return new mod.MediaElementPlayout({
    playbackRate: opts.playbackRate?.(),
    preservesPitch: opts.preservesPitch,
  });
}
