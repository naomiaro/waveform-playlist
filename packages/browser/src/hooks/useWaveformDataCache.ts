/**
 * useWaveformDataCache
 *
 * Generates a WaveformData object per unique AudioBuffer in a web worker.
 * These enable near-instant zoom changes via WaveformData.resample() instead
 * of re-scanning raw audio samples.
 *
 * Results are looked up by AudioBuffer during render (`getWaveformData`), so a
 * `tracks` change that only rearranges clips of already-generated buffers
 * causes no state update here (#692). The only state is `version`, bumped when
 * a worker job finishes: depend on it to recompute peaks for the clips that
 * share that buffer.
 *
 * Behavior:
 * - Creates the worker lazily on first clip needing generation
 * - Generates waveform data once per unique AudioBuffer; a job keeps running
 *   across `tracks` changes
 * - At the scale the finest zoom (`baseScale`, in samples at `viewRate`) needs
 *   in the buffer's own samples; again when a later zoom or rate needs a finer
 *   one, since `resample()` only goes coarser
 * - A failed job is warned once and tried again on the next `tracks` change,
 *   up to worklets' `MAX_PEAK_GENERATION_ATTEMPTS` per buffer
 * - Terminates the worker on unmount
 */

import { useState, useEffect, useRef, useCallback } from 'react';
import { peaksScaleAtZoom } from '@waveform-playlist/core';
import type { ClipTrack } from '@waveform-playlist/core';
import {
  MAX_PEAK_GENERATION_ATTEMPTS,
  peakGenerationFailureText,
} from '@waveform-playlist/worklets';
import type WaveformData from 'waveform-data';
import { createPeaksWorker, type PeaksWorkerApi } from '../workers/peaksWorker';

export interface UseWaveformDataCacheReturn {
  /** Worker-generated waveform data for a buffer, once ready. Stable identity. */
  getWaveformData: (audioBuffer: AudioBuffer) => WaveformData | undefined;
  /** Bumped each time a buffer's waveform data becomes available. */
  version: number;
}

function buffersNeedingGeneration(
  tracks: readonly ClipTrack[],
  generated: WeakMap<AudioBuffer, WaveformData>,
  scaleFor: (audioBuffer: AudioBuffer) => number,
  inflight: WeakMap<AudioBuffer, Promise<void>>,
  failures: WeakMap<AudioBuffer, number>
): Set<AudioBuffer> {
  const buffers = new Set<AudioBuffer>();
  for (const track of tracks) {
    for (const clip of track.clips) {
      // Clips with their own waveformData never need the worker.
      if (!clip.audioBuffer || clip.waveformData) continue;
      if (inflight.has(clip.audioBuffer)) continue;
      const made = generated.get(clip.audioBuffer);
      if (made && !(made.scale > scaleFor(clip.audioBuffer))) continue;
      if ((failures.get(clip.audioBuffer) ?? 0) >= MAX_PEAK_GENERATION_ATTEMPTS) continue;
      buffers.add(clip.audioBuffer);
    }
  }
  return buffers;
}

export function useWaveformDataCache(
  tracks: readonly ClipTrack[],
  baseScale: number,
  /** The rate `baseScale` counts samples at (the AudioContext's). Without it: each buffer's own. */
  viewRate?: number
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

  useEffect(() => {
    const generatedByBuffer = generatedByBufferRef.current;
    const inflightByBuffer = inflightByBufferRef.current;
    const session = mountSessionRef.current;
    const failuresByBuffer = failuresByBufferRef.current;
    const scaleFor = (audioBuffer: AudioBuffer) =>
      peaksScaleAtZoom(baseScale, viewRate ?? audioBuffer.sampleRate, audioBuffer.sampleRate);
    const buffers = buffersNeedingGeneration(
      tracks,
      generatedByBuffer,
      scaleFor,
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
          scale: scaleFor(audioBuffer),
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
    // `version`: a job that finished may have been asked for at a coarser scale
    // than the zoom levels or the rate need by now.
  }, [tracks, baseScale, viewRate, version, getWorker]);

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
