import { runInNewContext } from 'node:vm';
import { afterEach, expect, it, vi } from 'vitest';
import WaveformData from 'waveform-data';
import { createPeaksWorker } from '../workers/peaksWorker';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('keeps both channels in the final partial bin of a 16-bit waveform', async () => {
  // Run the same Blob script that createPeaksWorker gives the browser.
  const createURL = vi.spyOn(URL, 'createObjectURL');
  vi.stubGlobal('Worker', class {});
  createPeaksWorker();
  const blob = createURL.mock.calls[0][0] as Blob;
  const self = { onmessage: vi.fn(), postMessage: vi.fn() };
  runInNewContext(await blob.text(), { self, ArrayBuffer });
  self.onmessage({
    data: {
      channels: [
        Float32Array.of(0, 0, 0, 0.25, 0.5).buffer,
        Float32Array.of(0, 0, 0, -0.5, -1).buffer,
      ],
      length: 5,
      scale: 3,
      bits: 16,
      sample_rate: 48000,
      amplitude_scale: 1,
      split_channels: true,
    },
  });

  const peaks = WaveformData.create(self.postMessage.mock.calls[0][0].buffer);
  expect([peaks.channel(0).min_sample(1), peaks.channel(0).max_sample(1)]).toEqual([8191, 16383]);
  expect([peaks.channel(1).min_sample(1), peaks.channel(1).max_sample(1)]).toEqual([
    -32767, -16384,
  ]);
});
