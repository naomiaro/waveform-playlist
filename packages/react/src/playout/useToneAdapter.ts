import type { TrackId } from '@waveform-playlist/core';
import { useCallback, useEffect, useLayoutEffect, useRef } from 'react';
import type {
  EffectsFunction,
  SoundFontCache,
  ToneAdapter,
  TrackEffectsFunction,
} from '@waveform-playlist/playout';
import type { CreateAdapter } from './createAdapter';
import { installCommand } from '../utils/installCommand';

/** Options of {@link useToneAdapter}: what the Tone.js adapter is made with. */
export interface UseToneAdapterOptions {
  /** Master effects chain (`useDynamicEffects().masterEffects`). A new
   *  function makes a new `createAdapter`, so the provider builds a new engine. */
  effects?: EffectsFunction;
  /**
   * Returns the effects function of a track by id, or `undefined` for none:
   * pass `getTrackEffectsFunction` from `useTrackDynamicEffects()`. Called
   * when a track's audio graph is built, with the function of the latest
   * render: a new function builds nothing, so an inline arrow is fine, and a
   * different result for a track that is already built applies the next time
   * that track is built: when it is removed and added again. An
   * `arrangement.setTracks()` builds no track again that stays.
   */
  trackEffects?: (trackId: TrackId) => TrackEffectsFunction | undefined;
  /** SoundFont cache for sample-based MIDI playback. When given, MIDI clips use
   *  SoundFont samples instead of PolySynth synthesis. The adapter is made
   *  with it, and told when it changes. */
  soundFontCache?: SoundFontCache;
  /** Requested AudioContext sample rate: passed to playout's
   *  `configureGlobalContext` before the adapter is made, which keeps an
   *  existing context's rate and which Tone.js 15.1.22 ignores (warning when
   *  the rates differ). Read when an adapter is made. */
  sampleRate?: number;
  /** Ticks per quarter note, a whole number from 1; 192 when not given, as in
   *  Tone.js. A given one is also the `PPQ` of `Tone.getTransport()`, so that
   *  `"480i"` in your own Tone.js parts is the beat at `ppqn: 480`. Tone.js does not convert parts it has: make them once the
   *  provider is ready. With some on its Transport already its PPQ stays, with a
   *  warning. Read when an adapter is made. */
  ppqn?: number | undefined;
  /** Output latency in seconds, when you know it better than the browser: the
   *  playhead waits for it, and a take skips it when `roundTripLatency` is not
   *  given. A change reaches the running adapter: no new engine, and playback
   *  goes on. `undefined`: what the browser reports. */
  outputLatency?: number | undefined;
  /** Round trip in seconds, output and input together, as you measured it: a
   *  take and its preview skip it in the place of the output latency. Tone.js's
   *  look-ahead is added, so do not count it in. A take keeps the value its
   *  playback began with; a change after that is for the next. */
  roundTripLatency?: number | undefined;
}

// Built when thrown, so a bundler can drop it with the code that throws it.
const installHint = (): string =>
  '@waveform-playlist/playout (and its peer `tone`) is required for the Tone.js engine. ' +
  'Install with: ' +
  installCommand('@waveform-playlist/playout', 'tone') +
  '.';

/** The adapter this hook made last, and the SoundFont cache it was given. */
interface MadeAdapter {
  adapter: ToneAdapter;
  soundFontCache: SoundFontCache | undefined;
}

/**
 * The `createAdapter` of `WebAudioProvider` for the Tone.js engine
 * (`@waveform-playlist/playout`). Nothing of `tone` or `playout` is loaded
 * until the provider builds an engine: the function imports the engine then.
 * It is a new function only when `effects` changes. One provider per call of
 * the hook: a new SoundFont cache is told to the adapter made last.
 */
export function useToneAdapter(options: UseToneAdapterOptions = {}): CreateAdapter {
  const { effects, trackEffects, soundFontCache, sampleRate, ppqn } = options;
  const { outputLatency, roundTripLatency } = options;
  // The latest committed values, read when they are needed.
  const trackEffectsRef = useRef(trackEffects);
  const sampleRateRef = useRef(sampleRate);
  const ppqnRef = useRef(ppqn);
  const soundFontCacheRef = useRef(soundFontCache);
  const latenciesRef = useRef({ outputLatency, roundTripLatency });
  useLayoutEffect(() => {
    trackEffectsRef.current = trackEffects;
    sampleRateRef.current = sampleRate;
    ppqnRef.current = ppqn;
  });
  const madeRef = useRef<MadeAdapter | null>(null);

  // The adapter keeps ONE lookup for its whole life and calls it whenever it
  // builds a track; it reads the option through a ref.
  const resolveTrackEffects = useCallback(
    (trackId: TrackId) => trackEffectsRef.current?.(trackId),
    []
  );

  const createAdapter = useCallback(async () => {
    // `.catch` rather than try/catch: esbuild then leaves an import it cannot
    // resolve to fail here at run time instead of failing the app's build.
    const mod = await import('@waveform-playlist/playout').catch((originalErr: unknown) => {
      console.warn(
        '[waveform-playlist] @waveform-playlist/playout dynamic import failed: ' +
          String(originalErr)
      );
      throw new Error(installHint());
    });
    const rate = sampleRateRef.current;
    if (rate !== undefined) {
      // Non-fatal: a failed configuration falls back to the default rate.
      try {
        mod.configureGlobalContext({ sampleRate: rate });
      } catch (ctxErr) {
        console.warn(
          '[waveform-playlist] configureGlobalContext failed (continuing with default rate): ' +
            String(ctxErr)
        );
      }
    }
    // The cache as of now: one that changed while the engine was loading was
    // told to no adapter, and the adapter is made with it.
    const cache = soundFontCacheRef.current;
    const adapter = mod.createToneAdapter({
      effects,
      trackEffects: resolveTrackEffects,
      soundFontCache: cache,
      ...latenciesRef.current,
      ppqn: ppqnRef.current,
    });
    // A cache that changed while the adapter was being made was told to the
    // adapter made before (or to none): this one gets it now. If that throws,
    // the adapter is disposed here, since the provider never received it.
    const now = soundFontCacheRef.current;
    if (now !== cache) {
      try {
        adapter.setSoundFontCache(now);
      } catch (err) {
        adapter.dispose();
        throw err;
      }
    }
    madeRef.current = { adapter, soundFontCache: now };
    return adapter;
  }, [effects, resolveTrackEffects]);

  // A new cache reaches the adapter made last without a new engine: MIDI
  // tracks move from PolySynth to the SoundFont (or back) in place. A
  // disposed adapter ignores it.
  useEffect(() => {
    soundFontCacheRef.current = soundFontCache;
    const made = madeRef.current;
    if (made === null || made.soundFontCache === soundFontCache) return;
    madeRef.current = { ...made, soundFontCache };
    made.adapter.setSoundFontCache(soundFontCache);
  }, [soundFontCache]);

  // A latency that changed is set on the adapter made last; the next one is
  // made with it.
  useEffect(() => {
    const before = latenciesRef.current;
    latenciesRef.current = { outputLatency, roundTripLatency };
    const adapter = madeRef.current?.adapter;
    if (!adapter) return;
    if (!Object.is(before.outputLatency, outputLatency)) adapter.outputLatency = outputLatency;
    if (!Object.is(before.roundTripLatency, roundTripLatency)) {
      adapter.roundTripLatency = roundTripLatency;
    }
  }, [outputLatency, roundTripLatency]);

  return createAdapter;
}
