import type { Bits, Peaks } from './types';

/**
 * The mono mix of a clip's channel peaks: for each pixel, the mean of every
 * channel's min and the mean of every channel's max, in a new array of `bits`
 * (the fraction is dropped, as a typed array stores it). As long as the first
 * channel. What both editors draw for a clip drawn with one channel (core's
 * `drawnChannelCount`), the live preview of a take under `mono` included.
 * Of peaks of one sample each this is the true mix. Bars can only be averaged: those
 * of channels that cancel each other stay tall.
 */
export function mixPeaksToMono(channelPeaks: readonly Peaks[], bits: Bits): Peaks {
  const weight = 1 / channelPeaks.length;
  const length = channelPeaks[0]?.length ?? 0;
  const mixed: Peaks = bits === 8 ? new Int8Array(length) : new Int16Array(length);
  for (let i = 0; i < length; i += 2) {
    let min = 0;
    let max = 0;
    for (const channel of channelPeaks) {
      min += weight * channel[i];
      max += weight * channel[i + 1];
    }
    mixed[i] = min;
    mixed[i + 1] = max;
  }
  return mixed;
}
