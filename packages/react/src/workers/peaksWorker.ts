/**
 * The peaks worker as this editor uses it: the waveform-data worker of
 * `@waveform-playlist/worklets`, whose binary result is read into a
 * `WaveformData` here (worklets does not depend on waveform-data, so the
 * reading stays in the packages that have it).
 */

import WaveformData from 'waveform-data';
import { createWaveformDataWorker, type WaveformDataRequest } from '@waveform-playlist/worklets';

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
