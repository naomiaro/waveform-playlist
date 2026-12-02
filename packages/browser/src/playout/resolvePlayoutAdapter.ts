import type { PlayoutAdapter } from '@waveform-playlist/engine';
import type {
  EffectsFunction,
  SoundFontCache,
  TrackEffectsFunction,
} from '@waveform-playlist/playout';
import { syncSoundFontCacheToAdapter } from '../soundFontSync';
import { installCommand } from '../utils/installCommand';

/** Options for {@link resolvePlayoutAdapter}. */
export interface ResolvePlayoutAdapterOptions {
  /** Consumer-supplied factory. When present, the default engine is never imported. */
  createAdapter?: () => PlayoutAdapter;
  /** Master effects function — forwarded to the default Tone.js adapter only. */
  effects?: EffectsFunction;
  /** Per-track effects lookup by track id — forwarded to the default Tone.js adapter only. */
  trackEffects?: (trackId: string) => TrackEffectsFunction | undefined;
  /**
   * SoundFont cache: the default Tone.js adapter is created with it; an
   * adapter from `createAdapter` is given it through `setSoundFontCache`,
   * when it has that method and there is a cache. Once per adapter either way.
   */
  soundFontCache?: SoundFontCache;
  /** Desired AudioContext sample rate — configures the global Tone context (default path only). */
  sampleRate?: number;
}

// Built when thrown, so a bundler can drop it with the code that throws it.
const installHint = (): string =>
  '@waveform-playlist/playout (and its peer `tone`) is required for the default WebAudio engine. ' +
  'Install with: ' +
  installCommand('@waveform-playlist/playout', 'tone') +
  ' — or pass a custom `createAdapter`.';

/**
 * Resolve a {@link PlayoutAdapter}. With `createAdapter`, returns its result
 * (given the SoundFont cache, see the option) and never touches the default
 * engine — so consumers with a custom adapter install neither
 * `@waveform-playlist/playout` nor `tone`. Otherwise dynamically imports
 * the Tone.js engine, rethrowing a friendly install hint (and console.warn-ing the
 * original error) when the optional peer is absent.
 */
export async function resolvePlayoutAdapter(
  opts: ResolvePlayoutAdapterOptions
): Promise<PlayoutAdapter> {
  if (opts.createAdapter) {
    const adapter = await opts.createAdapter();
    // Without a cache nothing is said: the factory may have given its
    // adapter one of its own.
    if (opts.soundFontCache) syncSoundFontCacheToAdapter(adapter, opts.soundFontCache);
    return adapter;
  }

  let mod: typeof import('@waveform-playlist/playout');
  try {
    mod = await import('@waveform-playlist/playout');
  } catch (originalErr) {
    console.warn(
      '[waveform-playlist] @waveform-playlist/playout dynamic import failed: ' + String(originalErr)
    );
    throw new Error(installHint());
  }

  if (opts.sampleRate !== undefined) {
    // Non-fatal: a failed context configuration falls back to the default rate
    // (restores pre-#510 behavior — it was caught in the old mount-time initializer).
    try {
      mod.configureGlobalContext({ sampleRate: opts.sampleRate });
    } catch (ctxErr) {
      console.warn(
        '[waveform-playlist] configureGlobalContext failed (continuing with default rate): ' +
          String(ctxErr)
      );
    }
  }
  return mod.createToneAdapter({
    effects: opts.effects,
    trackEffects: opts.trackEffects,
    soundFontCache: opts.soundFontCache,
  });
}
