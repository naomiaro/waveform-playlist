/**
 * The cut of the peaks an editor generated from its audio, the one rule of both
 * editors: each bar goes from the lowest to the highest sample under its pixel,
 * at any zoom. The generated peaks, one per 128 samples, give the part of a
 * pixel made of whole peaks, and the audio gives the samples at its two edges.
 * So one coarse set of peaks serves every zoom.
 */
import { mixPeaksToMono } from './monoMix';
import { isPositiveFinite } from './positiveFinite';
import { sampleLinePeaks, sampleLineZoom } from './sampleLine';
import type { Bits, PeakData, Peaks } from './types';

/** Samples per peak of the peaks both editors generate: an AudioWorklet's block. */
export const GENERATED_PEAKS_SCALE = 128;

/** Peaks generated from audio, a set per channel: a waveform-data `WaveformData`. */
export interface GeneratedAudioPeaks {
  readonly scale: number;
  readonly bits: number;
  readonly length: number;
  channel(index: number): {
    min_sample(index: number): number;
    max_sample(index: number): number;
  };
}

/** The pixels of a cut, and the samples under them. */
export interface AudioPixels {
  /** How many. */
  readonly length: number;
  /** Where pixel `x` starts and the one before it ends, in the audio's samples (can be a fraction). */
  readonly sampleAt: (x: number) => number;
  /** Give the mono mix of the channels. */
  readonly mono: boolean;
}

/** A part of audio, in its own samples. */
export interface AudioPart {
  /** Default: 0. */
  readonly offsetSamples?: number;
  /** Default: all after the offset. */
  readonly durationSamples?: number;
  /** Give the mono mix of the channels. */
  readonly mono: boolean;
}

/** The part of the audio a clip plays, and the view it is drawn in. */
export interface AudioPeaksView extends AudioPart {
  /** The zoom, in samples at `viewRate`; can lie between whole samples. */
  readonly samplesPerPixel: number;
  readonly viewRate: number;
  /**
   * The width of the clip's box, which a cut is no wider than where the zoom is
   * no whole number of samples or counts them at another rate than the audio's.
   */
  readonly width?: number;
}

/** A pixel takes in a sample it touches; a sum of fractions can be a hair off a whole one. */
const ROUNDING = 1e-6;

/** A sample as the peaks worker stores it. */
function stored(sample: number, bits: Bits): number {
  const max = bits === 8 ? 127 : 32767;
  return Math.max(-max - 1, Math.min(max, Math.floor(max * sample)));
}

/**
 * Written for speed: a long clip at a close zoom has millions of pixels, cut at once
 * at each zoom step. `Math.min` over noise takes a fifth of the time of a
 * comparison, whose branch the processor cannot predict.
 */
function channelBars(
  samples: Float32Array,
  channel: ReturnType<GeneratedAudioPeaks['channel']>,
  { scale, length }: GeneratedAudioPeaks,
  bits: Bits,
  { length: width, sampleAt }: AudioPixels
): Peaks {
  const bars: Peaks = bits === 8 ? new Int8Array(width * 2) : new Int16Array(width * 2);
  let start = sampleAt(0);
  for (let x = 0; x < width; x++) {
    const from = Math.max(0, Math.floor(start + ROUNDING));
    start = sampleAt(x + 1);
    const to = Math.min(samples.length, Math.ceil(start - ROUNDING));

    // The whole peaks under the pixel; the last one of the audio can be shorter.
    const first = Math.ceil(from / scale);
    const last = to === samples.length ? length : Math.floor(to / scale);
    const hasPeaks = first < last;

    let low = Infinity;
    let high = -Infinity;
    for (let i = from, end = hasPeaks ? first * scale : to; i < end; i++) {
      low = Math.min(low, samples[i]);
      high = Math.max(high, samples[i]);
    }
    for (let i = hasPeaks ? last * scale : to; i < to; i++) {
      low = Math.min(low, samples[i]);
      high = Math.max(high, samples[i]);
    }
    let min = low <= high ? stored(low, bits) : Infinity;
    let max = low <= high ? stored(high, bits) : -Infinity;
    for (let peak = first; peak < last; peak++) {
      min = Math.min(min, channel.min_sample(peak));
      max = Math.max(max, channel.max_sample(peak));
    }
    if (min > max) continue; // no audio there: silence
    bars[2 * x] = min;
    bars[2 * x + 1] = max;
  }
  return bars;
}

/** Min/max pairs of one sample each. */
function samplePairs(samples: Float32Array, from: number, to: number, bits: Bits): Peaks {
  const length = Math.max(0, to - from) * 2;
  const pairs: Peaks = bits === 8 ? new Int8Array(length) : new Int16Array(length);
  for (let i = from, at = 0; i < to; i++) {
    const value = stored(samples[i], bits);
    pairs[at++] = value;
    pairs[at++] = value;
  }
  return pairs;
}

function bitsOf({ bits }: GeneratedAudioPeaks): Bits {
  return bits === 8 ? 8 : 16;
}

/** The peaks of each channel of the audio, or their mono mix. */
function channelPeaks(
  audio: AudioBuffer,
  bits: Bits,
  mono: boolean,
  cut: (samples: Float32Array, channel: number) => Peaks
): PeakData['data'] {
  const data = Array.from({ length: audio.numberOfChannels }, (_, c) =>
    cut(audio.getChannelData(c), c)
  );
  return mono && data.length > 1 ? [mixPeaksToMono(data, bits)] : data;
}

/**
 * The samples of a part of audio, for the line drawn through them: a min/max pair
 * of each, and of the one after them, where the line is on its way to.
 */
export function audioSamples(
  audio: AudioBuffer,
  generated: GeneratedAudioPeaks,
  { offsetSamples = 0, durationSamples = audio.length - offsetSamples, mono }: AudioPart
): PeakData {
  const bits = bitsOf(generated);
  const end = Math.min(audio.length, offsetSamples + durationSamples + 1);
  const data = channelPeaks(audio, bits, mono, (samples) =>
    samplePairs(samples, offsetSamples, end, bits)
  );
  return { length: Math.max(0, end - offsetSamples), bits, data };
}

/**
 * The bars of audio on any grid of pixels, one that is not even included (a
 * clip under a changing tempo): each from the lowest to the highest sample the
 * pixel touches. `generated` is the audio's own, one set per channel.
 */
export function audioBars(
  audio: AudioBuffer,
  generated: GeneratedAudioPeaks,
  pixels: AudioPixels
): PeakData {
  const bits = bitsOf(generated);
  const data = channelPeaks(audio, bits, pixels.mono, (samples, c) =>
    channelBars(samples, generated.channel(c), generated, bits, pixels)
  );
  return { length: pixels.length, bits, data };
}

/**
 * What to draw of a clip's audio at a zoom: its bars, each exact, or at the
 * closest zooms its samples, for the line through them (`sampleLinePeaks`).
 *
 * At a whole zoom pixels are counted from the start of the audio, so that the
 * pieces of a split have the bars of the whole. Else they start with the clip.
 */
export function cutAudioPeaks(
  audio: AudioBuffer,
  generated: GeneratedAudioPeaks,
  view: AudioPeaksView
): PeakData {
  const { samplesPerPixel, viewRate, mono, offsetSamples = 0, width } = view;
  const { sampleRate } = audio;
  const durationSamples = view.durationSamples ?? audio.length - offsetSamples;
  const isScaled =
    viewRate !== sampleRate && isPositiveFinite(viewRate) && isPositiveFinite(sampleRate);
  const lineZoom = sampleLineZoom(1, samplesPerPixel, viewRate, sampleRate);
  if (lineZoom) {
    const samples = audioSamples(audio, generated, view);
    return sampleLinePeaks(samples, lineZoom, {
      played: durationSamples,
      width: isScaled ? width : undefined,
    });
  }
  const isWhole = !isScaled && Number.isInteger(samplesPerPixel);
  const zoom = isScaled ? (samplesPerPixel * sampleRate) / viewRate : samplesPerPixel;
  const end = Math.min(audio.length, offsetSamples + durationSamples);
  const firstPixel = isWhole ? Math.floor(offsetSamples / zoom) : offsetSamples / zoom;
  const available = Math.max(0, Math.ceil(end / zoom - firstPixel - ROUNDING));
  const length = isWhole ? available : Math.min(width ?? Infinity, available);
  return audioBars(audio, generated, {
    length,
    sampleAt: (x) => (firstPixel + x) * zoom,
    mono,
  });
}
