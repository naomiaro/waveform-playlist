/**
 * usePeakSources
 *
 * What the clips of an arrangement can be drawn from (#1262): their own peaks
 * and the ones the worker generates from their audio, and the zoom limit that
 * follows. Apart from `useArrangementView`, because the zoom needs the limit
 * and the drawn rows need the zoom.
 */
import { useMemo, useRef } from 'react';
import { clipKind, finestZoomOfClips, isLoadingClip } from '@waveform-playlist/core';
import type { ArrangementTrack, ClipTrack } from '@waveform-playlist/core';
import type { Arrangement } from '@waveform-playlist/engine';
import type WaveformData from 'waveform-data';
import { useArrangementTracks } from '../hooks/useArrangementTracks';
import { useWaveformDataCache } from '../hooks/useWaveformDataCache';
import { EMPTY_LOADED_TRACKS, loadedTracks, type LoadedTracksCache } from '../utils/loadedTracks';
import { usableWaveformData } from '../utils/placeholderPeaks';

export interface PeakSourcesOptions {
  /** The provider's `regeneratePeaks`. */
  regeneratePeaks: boolean;
  /** The finest zoom level: the scale the worker generates peaks at. */
  baseScale: number;
  /** The view's rate, or `null` while the provider does not know its real one. */
  knownSampleRate: number | null;
}

export interface PeakSources {
  arrangementTracks: readonly ArrangementTrack[];
  /** The arrangement's tracks without their loading clips. Never write to them. */
  tracks: readonly ClipTrack[];
  /** Worker-generated waveform data for a buffer, once ready. */
  getWaveformData: (audioBuffer: AudioBuffer) => WaveformData | undefined;
  /** Bumped each time a buffer's waveform data becomes available. */
  version: number;
  /**
   * The finest zoom every clip has peaks for (core's `finestZoomOfClips`), 0
   * for no limit. A clip without peaks yet, and a MIDI clip, set none; nor
   * does any clip before the real rate is known, which would move the zoom for
   * a rate that is only assumed.
   */
  finestZoom: number;
}

export function usePeakSources(
  arrangement: Arrangement,
  { regeneratePeaks, baseScale, knownSampleRate }: PeakSourcesOptions
): PeakSources {
  const arrangementTracks = useArrangementTracks(arrangement);

  // A projection of the arrangement, kept so that each pass can hand back
  // what did not change; nothing reads it as state.
  const loadedCacheRef = useRef<LoadedTracksCache>(EMPTY_LOADED_TRACKS);
  const tracks = useMemo(() => {
    const next = loadedTracks(arrangementTracks, loadedCacheRef.current);
    loadedCacheRef.current = next.cache;
    return next.tracks;
  }, [arrangementTracks]);

  // Without the assumed rate before the first adapter: peaks made for it would
  // be at another scale than the zoom levels once the real rate is known.
  const { getWaveformData, version } = useWaveformDataCache(
    tracks,
    baseScale,
    knownSampleRate ?? undefined,
    regeneratePeaks
  );

  const finestZoom = useMemo(() => {
    if (knownSampleRate === null) return 0;
    const peaks = arrangementTracks
      .flatMap((track) => track.clips)
      .filter((clip) => isLoadingClip(clip) || clipKind(clip) !== 'midi')
      .map((clip) => [
        usableWaveformData(clip),
        !isLoadingClip(clip) && clip.audioBuffer ? getWaveformData(clip.audioBuffer) : undefined,
      ]);
    return finestZoomOfClips(peaks, knownSampleRate);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `version` invalidates the ref-backed lookup
  }, [arrangementTracks, getWaveformData, version, knownSampleRate]);

  return useMemo(
    () => ({ arrangementTracks, tracks, getWaveformData, version, finestZoom }),
    [arrangementTracks, tracks, getWaveformData, version, finestZoom]
  );
}
