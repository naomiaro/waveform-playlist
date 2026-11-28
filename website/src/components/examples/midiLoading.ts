/**
 * MIDI loading shared by the MIDI example pages: the SoundFont, and the page's
 * own .mid file loaded into the arrangement.
 */

import React from 'react';
import type { Arrangement } from '@waveform-playlist/engine';
import { loadMidiTracks } from '@dawcore/midi';
import { SoundFontCache, getGlobalAudioContext } from '@waveform-playlist/playout';

/**
 * Load a SoundFont file and return a SoundFontCache instance.
 * The cache is created once and persists across re-renders.
 */
export function useSoundFontCache(url?: string): {
  cache?: SoundFontCache;
  loading: boolean;
  error: string | null;
} {
  const cacheRef = React.useRef<SoundFontCache | null>(null);
  const [cache, setCache] = React.useState<SoundFontCache | undefined>(undefined);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!url) {
      setCache(undefined);
      setLoading(false);
      setError(null);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError(null);

    const loadSoundFont = async () => {
      // Reuse existing cache if already loaded
      if (cacheRef.current?.isLoaded) {
        setCache(cacheRef.current);
        if (!cancelled) setLoading(false);
        return;
      }

      try {
        // No context option — SoundFontCache uses OfflineAudioContext
        // internally, which doesn't require user gesture and avoids Firefox's
        // "AudioContext was prevented from starting automatically" warning.
        const sfCache = await SoundFontCache.fromUrl(url);
        if (!cancelled) {
          cacheRef.current = sfCache;
          setCache(sfCache);
          setLoading(false);
        }
      } catch (err) {
        console.warn('[waveform-playlist] Failed to load SoundFont:', err);
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Failed to load SoundFont');
          setLoading(false);
        }
      }
    };

    loadSoundFont();

    return () => {
      cancelled = true;
    };
  }, [url]);

  return { cache, loading, error };
}

export const errorMessage = (err: unknown): string => (err instanceof Error ? err.message : String(err));

export type BaseMidiState =
  | { status: 'loading' }
  | { status: 'loaded' }
  | { status: 'failed'; message: string };

/**
 * Loads the page's own .mid file (`src`) into `arrangement` once: its tracks are
 * added, then the undo history is cleared (the first load is not an undo
 * step), then the status says loaded. A run that is aborted (StrictMode's
 * first run, an unmount) adds nothing.
 */
export function useBaseMidi(arrangement: Arrangement, src: string): BaseMidiState {
  const [state, setState] = React.useState<BaseMidiState>({ status: 'loading' });
  // Set once the tracks are in: a Fast Refresh runs the effect again and must
  // not add them a second time
  const addedRef = React.useRef(false);

  React.useEffect(() => {
    if (addedRef.current) return undefined;
    const controller = new AbortController();
    loadMidiTracks(src, {
      sampleRate: getGlobalAudioContext().sampleRate,
      signal: controller.signal,
    })
      .then((tracks) => {
        if (controller.signal.aborted) return;
        tracks.forEach((track) => arrangement.addTrack(track));
        arrangement.clearHistory();
        addedRef.current = true;
        setState({ status: 'loaded' });
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        setState({ status: 'failed', message: errorMessage(err) });
      });
    return () => controller.abort();
  }, [arrangement, src]);

  return state;
}
