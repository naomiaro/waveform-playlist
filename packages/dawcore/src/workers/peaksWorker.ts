/**
 * The peaks worker as this editor uses it: core's waveform-data worker, whose
 * binary result is read into a `WaveformData` here (core has no runtime
 * dependency, so the reading stays in the packages that have waveform-data).
 */

import WaveformData from 'waveform-data';
import { createWaveformDataWorker, type WaveformDataRequest } from '@waveform-playlist/core';

export interface PeaksWorkerApi {
  generate(request: WaveformDataRequest): Promise<WaveformData>;
  /** True once the worker failed or was terminated: every generate() rejects.
   * Discard this instance and create a fresh one. */
  isTerminated(): boolean;
  terminate(): void;
}

export function createPeaksWorker(): PeaksWorkerApi {
  const worker = createWaveformDataWorker();
  return {
    generate: (request) => worker.generate(request).then((buffer) => WaveformData.create(buffer)),
    isTerminated: () => worker.isTerminated(),
    terminate: () => worker.terminate(),
  };
}
