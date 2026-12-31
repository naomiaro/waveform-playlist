/**
 * useWaveformDataCache
 *
 * Generates a WaveformData object per unique AudioBuffer in a web worker.
 * With the audio itself they give the bars at every zoom (core's
 * `cutAudioPeaks`), so a buffer needs one job, whatever the zoom levels are.
 *
 * Results are looked up by AudioBuffer during render (`getWaveformData`), so a
 * `tracks` change that only rearranges clips of already-generated buffers
 * causes no state update here (#692). The only state is `version`, bumped when
 * a worker job finishes: depend on it to recompute peaks for the clips that
 * share that buffer.
 *
 * Behavior:
 * - Creates the worker lazily on first clip needing generation
 * - One job at a time per unique AudioBuffer; it keeps running across `tracks`
 *   changes
 * - At core's `GENERATED_PEAKS_SCALE`, as `<daw-editor>`. Until they are there
 *   the clip is blank
 * - For a clip with its own `waveformData` only with `regeneratePeaks` on, when
 *   those are at another rate or too coarse for the zoom shown now (core's
 *   `wantsGeneratedPeaks`)
 * - A failed job is warned once and tried again on the next `tracks` change or
 *   when another job finishes, up to worklets' `MAX_PEAK_GENERATION_ATTEMPTS`
 *   per buffer
 * - Terminates the worker on unmount
 */

import { useState, useEffect, useRef, useCallback } from 'react';
import {
  GENERATED_PEAKS_SCALE,
  usableWaveformData,
  wantsGeneratedPeaks,
} from '@waveform-playlist/core';
import type { ClipTrack, WaveformDataObject } from '@waveform-playlist/core';
import {
  MAX_PEAK_GENERATION_ATTEMPTS,
  peakGenerationFailureText,
} from '@waveform-playlist/worklets';
import type WaveformData from 'waveform-data';
import { createPeaksWorker, type PeaksWorkerApi } from '../workers/peaksWorker';

export interface UseWaveformDataCacheReturn {
  /** Worker-generated waveform data for a buffer, when it is there. */
  getWaveformData: (audioBuffer: AudioBuffer) => WaveformData | undefined;
  /** Bumped each time a buffer's waveform data becomes available. */
  version: number;
}

function buffersNeedingGeneration(
  tracks: readonly ClipTrack[],
  hasGenerated: (audioBuffer: AudioBuffer) => boolean,
  /** Whether a clip with these peaks of its own needs the worker's too. */
  wantsGenerated: (own: WaveformDataObject | undefined) => boolean,
  inflight: WeakMap<AudioBuffer, Promise<void>>,
  failures: WeakMap<AudioBuffer, number>
): Set<AudioBuffer> {
  const buffers = new Set<AudioBuffer>();
  for (const track of tracks) {
    for (const clip of track.clips) {
      if (!clip.audioBuffer) continue;
      if (!wantsGenerated(usableWaveformData(clip))) continue;
      if (inflight.has(clip.audioBuffer)) continue;
      if (hasGenerated(clip.audioBuffer)) continue;
      if ((failures.get(clip.audioBuffer) ?? 0) >= MAX_PEAK_GENERATION_ATTEMPTS) continue;
      buffers.add(clip.audioBuffer);
    }
  }
  return buffers;
}

export function useWaveformDataCache(
  tracks: readonly ClipTrack[],
  /** The view, for clips with peaks of their own. */
  {
    samplesPerPixel,
    viewRate,
    regeneratePeaks = false,
  }: {
    samplesPerPixel: number;
    /** The AudioContext's. Without it own peaks are taken to be at it. */
    viewRate?: number;
    regeneratePeaks?: boolean;
  }
): UseWaveformDataCacheReturn {
  const [version, setVersion] = useState(0);

  const workerRef = useRef<PeaksWorkerApi | null>(null);
  const generatedByBufferRef = useRef<WeakMap<AudioBuffer, WaveformData>>(new WeakMap());
  const inflightByBufferRef = useRef<WeakMap<AudioBuffer, Promise<void>>>(new WeakMap());
  const failuresByBufferRef = useRef<WeakMap<AudioBuffer, number>>(new WeakMap());
  // Changes on unmount. A job started in an earlier mount (StrictMode
  // remounts, or a real unmount) must not set state or warn.
  const mountSessionRef = useRef(0);

  // Stable callback to get or create the worker.
  // Also replaces a crashed worker (onerror marks it terminated) — reusing
  // it would reject every later generation until the component remounts.
  const getWorker = useCallback(() => {
    if (!workerRef.current || workerRef.current.isTerminated()) {
      workerRef.current = createPeaksWorker();
    }
    return workerRef.current;
  }, []);

  const getWaveformData = useCallback(
    (audioBuffer: AudioBuffer) => generatedByBufferRef.current.get(audioBuffer),
    []
  );

  /** Whether a clip with these peaks of its own needs the worker's at this zoom too. */
  const wantsGenerated = useCallback(
    (own: WaveformDataObject | undefined) =>
      wantsGeneratedPeaks(own, {
        samplesPerPixel,
        viewRate: viewRate ?? own?.sample_rate ?? 0,
        regeneratePeaks,
      }),
    [samplesPerPixel, viewRate, regeneratePeaks]
  );

  useEffect(() => {
    const generatedByBuffer = generatedByBufferRef.current;
    const inflightByBuffer = inflightByBufferRef.current;
    const session = mountSessionRef.current;
    const failuresByBuffer = failuresByBufferRef.current;
    const buffers = buffersNeedingGeneration(
      tracks,
      (audioBuffer) => generatedByBuffer.has(audioBuffer),
      wantsGenerated,
      inflightByBuffer,
      failuresByBuffer
    );
    if (buffers.size === 0) return;

    const worker = getWorker();

    for (const audioBuffer of buffers) {
      // .slice() channel buffers to avoid detaching the original AudioBuffer views
      const channels: ArrayBuffer[] = [];
      for (let c = 0; c < audioBuffer.numberOfChannels; c++) {
        channels.push(audioBuffer.getChannelData(c).slice().buffer as ArrayBuffer);
      }

      // Only clear the in-flight marker if it is still this job's: after an
      // unmount the map is replaced and a new job may own the buffer.
      const settle = () => {
        if (inflightByBuffer.get(audioBuffer) === job) {
          inflightByBuffer.delete(audioBuffer);
        }
      };

      const job: Promise<void> = worker
        .generate({
          channels,
          length: audioBuffer.length,
          sampleRate: audioBuffer.sampleRate,
          scale: GENERATED_PEAKS_SCALE,
          bits: 16,
          splitChannels: true,
        })
        .then((waveformData) => {
          generatedByBuffer.set(audioBuffer, waveformData);
          settle();
          if (mountSessionRef.current !== session) return;
          setVersion((v) => v + 1);
        })
        .catch((err) => {
          settle();
          // A job rejected by the unmount's terminate() is not a failure of
          // the buffer.
          if (mountSessionRef.current !== session) return;
          const attempts = (failuresByBuffer.get(audioBuffer) ?? 0) + 1;
          failuresByBuffer.set(audioBuffer, attempts);
          console.warn('[waveform-playlist] ' + peakGenerationFailureText(attempts, err));
        });

      inflightByBuffer.set(audioBuffer, job);
    }
  }, [tracks, wantsGenerated, getWorker, version]);

  // Terminate worker on unmount. Terminating rejects the jobs still running,
  // so forget them: a remount (StrictMode) starts them again on a new worker.
  useEffect(() => {
    return () => {
      mountSessionRef.current += 1;
      inflightByBufferRef.current = new WeakMap();
      workerRef.current?.terminate();
      workerRef.current = null;
    };
  }, []);

  return { getWaveformData, version };
}
