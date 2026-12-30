/**
 * Peak generation for real-time waveform visualization during recording.
 * Matches the format used by webaudio-peaks: min/max pairs with bit depth.
 */

/** A sample as peaks of a bit depth store it. Audio over full scale is cut there. */
function stored(sample: number, maxValue: number): number {
  return Math.max(-maxValue, Math.min(maxValue - 1, Math.floor(sample * maxValue)));
}

/** A start this close below a whole sample is that sample: 1440 * 1.4 is 2015.9999999999998. */
const ROUNDING = 1e-6;

/** Where a peak starts: at a zoom between whole samples, at the whole one below. */
function startOfPeak(peak: number, samplesPerPixel: number): number {
  return Math.floor(peak * samplesPerPixel + ROUNDING);
}

/**
 * The peaks from number `first` on that start in `samples`, whose first is sample
 * `origin` of the audio. The number cannot be told from `origin`: divided by the
 * zoom, the start of a peak can come out a hair above its number.
 */
function peaksOf(
  samples: Float32Array,
  samplesPerPixel: number,
  bits: 8 | 16,
  first = 0,
  origin = 0
): Int8Array | Int16Array {
  const numPeaks = Math.max(0, Math.ceil((origin + samples.length) / samplesPerPixel) - first);
  const peakArray = bits === 8 ? new Int8Array(numPeaks * 2) : new Int16Array(numPeaks * 2);
  const maxValue = 2 ** (bits - 1);
  const startOf = (peak: number) =>
    Math.min(startOfPeak(first + peak, samplesPerPixel) - origin, samples.length);

  for (let i = 0; i < numPeaks; i++) {
    const start = startOf(i);
    const end = startOf(i + 1);

    // One sample is its own min and max (drawn as a line, `sampleLine.ts`).
    // More are drawn as a bar, which always reaches the centre line.
    let min = samplesPerPixel === 1 ? samples[start] : 0;
    let max = min;

    for (let j = start; j < end; j++) {
      const value = samples[j];
      if (value < min) min = value;
      if (value > max) max = value;
    }

    peakArray[i * 2] = stored(min, maxValue);
    peakArray[i * 2 + 1] = stored(max, maxValue);
  }

  return peakArray;
}

/**
 * Generate peaks from audio samples in standard min/max pair format.
 *
 * @param samples - Audio samples to process
 * @param samplesPerPixel - Number of samples to represent in each peak
 * @param bits - Bit depth for peak values (8 or 16)
 * @returns Int8Array or Int16Array of peak values (min/max pairs)
 */
export function generatePeaks(
  samples: Float32Array,
  samplesPerPixel: number,
  bits: 8 | 16 = 16
): Int8Array | Int16Array {
  return peaksOf(samples, samplesPerPixel, bits);
}

/**
 * Append new peaks to existing peaks array.
 * This is used for incremental peak updates during recording.
 */
export function appendPeaks(
  existingPeaks: Int8Array | Int16Array,
  newSamples: Float32Array,
  samplesPerPixel: number,
  totalSamplesProcessed: number,
  bits: 8 | 16 = 16
): Int8Array | Int16Array {
  const maxValue = 2 ** (bits - 1);

  // Check if we have a partial peak from the last update
  const count = existingPeaks.length / 2;
  const samplesToComplete = startOfPeak(count, samplesPerPixel) - totalSamplesProcessed;

  // If there's a partial peak, we need to update the last peak
  if (samplesToComplete > 0) {
    const endIndex = Math.min(samplesToComplete, newSamples.length);

    // Get current min/max from last peak
    let min = existingPeaks[existingPeaks.length - 2] / maxValue;
    let max = existingPeaks[existingPeaks.length - 1] / maxValue;

    // Update with new samples
    for (let i = 0; i < endIndex; i++) {
      const value = newSamples[i];
      if (value < min) min = value;
      if (value > max) max = value;
    }

    // Update last peak
    const updated = new (bits === 8 ? Int8Array : Int16Array)(existingPeaks.length);
    updated.set(existingPeaks);
    updated[existingPeaks.length - 2] = stored(min, maxValue);
    updated[existingPeaks.length - 1] = stored(max, maxValue);

    // Generate peaks for remaining samples and concatenate
    const rest = newSamples.subarray(endIndex);
    const origin = totalSamplesProcessed + endIndex;
    const newPeaks = peaksOf(rest, samplesPerPixel, bits, count, origin);
    const result = new (bits === 8 ? Int8Array : Int16Array)(updated.length + newPeaks.length);
    result.set(updated);
    result.set(newPeaks, updated.length);
    return result;
  }

  // No partial peak, just concatenate
  const origin = count > 0 ? totalSamplesProcessed : 0;
  const newPeaks = peaksOf(newSamples, samplesPerPixel, bits, count, origin);
  const result = new (bits === 8 ? Int8Array : Int16Array)(existingPeaks.length + newPeaks.length);
  result.set(existingPeaks);
  result.set(newPeaks, existingPeaks.length);
  return result;
}
