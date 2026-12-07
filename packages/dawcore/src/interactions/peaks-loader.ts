/**
 * Load pre-computed waveform data from a .dat or .json file (BBC audiowaveform format).
 */

import WaveformData from 'waveform-data';
import { fetchPeaksFile } from '@waveform-playlist/core';

/**
 * Fetch and parse a waveform data file (.dat binary or .json) through core's
 * `fetchPeaksFile`, with its stall limit at the default: no data for 30
 * seconds fails the fetch with an `Error` named `'TimeoutError'` (#1074;
 * `peaks-src` has no attribute for the time). An aborted `signal` rejects
 * with its reason (an `AbortError`), as `fetch()` does.
 */
export async function loadWaveformDataFromUrl(
  src: string,
  signal?: AbortSignal
): Promise<WaveformData> {
  const data = await fetchPeaksFile(src, signal ? { signal } : {});
  // waveform-data's own type for the JSON format; the shape is checked by create().
  return WaveformData.create(data as Parameters<typeof WaveformData.create>[0]);
}
