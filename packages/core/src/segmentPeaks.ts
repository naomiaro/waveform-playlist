/**
 * The waveform of a clip whose pixels are of different lengths (`ClipSegment`), the
 * one rule of both editors: what is cut for it, and which peaks each bar and each
 * line is drawn from. Each editor makes its own canvas calls.
 */
import { audioBars, audioSamples, type GeneratedAudioPeaks } from './audioPeaks';
import { segmentAt, segmentPosition, type ClipSegment } from './clipSegments';
import { clipSourceSamples } from './clipTime';
import { sampleLineZoom } from './sampleLine';
import type { TimelineAxis } from './timelineAxis';
import type { AudioClip, PeakData } from './types';

/** What a clip is drawn from: the peaks, and the audio they were generated from. */
export interface SegmentPeaksSource {
  readonly peaks: GeneratedAudioPeaks & { readonly sample_rate: number };
  /** Only with peaks that were generated from it (one set per channel). */
  readonly audio?: AudioBuffer;
  /** A part of the peaks at their own scale, in samples at their own rate. For peaks without `audio`. */
  readonly extract: (offsetSamples: number, durationSamples: number) => PeakData;
}

/** The stretches of a clip on an axis (`TimelineAxis.clipSegments`), one where one zoom does for all of it. */
function segmentsOf(
  axis: TimelineAxis,
  clip: Pick<AudioClip, 'start' | 'duration'>,
  positionAt: (seconds: number) => number,
  length: number
): readonly ClipSegment[] {
  const { start, duration } = clip;
  const whole = () => {
    const pixelEnd = axis.pixelAtSeconds(start + duration) - axis.pixelAtSeconds(start);
    return [{ start: 0, end: length, pixelStart: 0, pixelEnd }];
  };
  return axis.clipSegments(clip, positionAt, length) ?? whole();
}

/** A take that is being recorded, and the peaks made of it so far. */
export interface RunningTake {
  /** Where it starts on the timeline, in seconds. */
  readonly start: number;
  /** The samples taken so far, and how many of the first its clip will leave out. */
  readonly samples: number;
  readonly lateSamples: number;
  /** The rate these are counted at. */
  readonly rate: number;
  /** Samples per peak, and how many of the first peaks are not drawn. */
  readonly scale: number;
  readonly skippedPeaks: number;
}

/** The stretches a running take is drawn in, where its clip will be: positions in the peaks that are drawn. */
export function takeSegments(
  axis: TimelineAxis,
  { start, samples, lateSamples, rate, scale, skippedPeaks }: RunningTake
): readonly ClipSegment[] {
  const played = samples - lateSamples;
  if (!(played > 0)) return [];
  const clip = { start, duration: played / rate };
  const partOfPeak = lateSamples / scale - skippedPeaks;
  const positionAt = (seconds: number) => (seconds * rate) / scale;
  return segmentsOf(axis, clip, positionAt, played / scale).map((segment) => ({
    ...segment,
    start: segment.start + partOfPeak,
    end: segment.end + partOfPeak,
  }));
}

/**
 * What to draw of a clip whose pixels are of different lengths, as wide as its box.
 * From its audio: exact bars, one per pixel, so without `segments`, and at the closest
 * zooms its samples. From given peaks: those, to be stretched over the segments.
 * `samplesPerPixel` is the zoom that decides between the two (`firstTempoZoom`).
 */
export function cutSegmentPeaks(
  clip: Pick<AudioClip, 'start' | 'offset' | 'duration'>,
  axis: TimelineAxis,
  { peaks, audio, extract }: SegmentPeaksSource,
  { samplesPerPixel, mono }: { readonly samplesPerPixel: number; readonly mono: boolean }
): PeakData {
  const rate = peaks.sample_rate;
  const { offsetSamples, durationSamples } = clipSourceSamples(clip, rate);
  const { width } = axis.clipBox(clip);
  const segmentsIn = (scale: number): readonly ClipSegment[] => {
    const peakAt = (seconds: number) => ((seconds + clip.offset) * rate - offsetSamples) / scale;
    return segmentsOf(axis, clip, peakAt, durationSamples / scale);
  };
  if (audio && sampleLineZoom(1, samplesPerPixel, axis.sampleRate, rate) === undefined) {
    const inPart = segmentPosition(segmentsIn(1));
    const sampleAt = (x: number) => offsetSamples + inPart(x);
    return audioBars(audio, peaks, { length: width, sampleAt, mono });
  }
  const scale = audio ? 1 : peaks.scale;
  const isSamples = scale === 1;
  const cut = audio
    ? audioSamples(audio, peaks, { offsetSamples, durationSamples, mono })
    : // Samples with the next one: their line ends on the way there.
      extract(offsetSamples, isSamples ? durationSamples + 1 : durationSamples);
  return {
    ...cut,
    length: width,
    ...(isSamples && { lineSamplesPerPixel: samplesPerPixel }),
    segments: segmentsIn(scale),
  };
}

/** Of a peak, by which the place of a pixel can be off; and of a zoom. */
const ROUNDING = 1e-6;

/** A stretch that is drawn as a line through its samples, at a zoom of its own. */
export interface SegmentLine extends ClipSegment {
  readonly samplesPerPixel: number;
}

/** How a waveform in segments is drawn. */
export interface SegmentDrawing {
  /** The stretches drawn as a line between two pixels. Each ends on the sample where the next begins. */
  readonly lines: (from: number, to: number) => SegmentLine[];
  /**
   * The peaks under the pixels from `from` to `to`, for a bar; `undefined` where a line
   * is drawn and past the end of the waveform.
   */
  readonly peaksUnder: (
    from: number,
    to: number
  ) => { readonly start: number; readonly end: number } | undefined;
}

/**
 * How to draw peaks in their segments. `isSamples`: each pair is one sample
 * (`PeakData.lineSamplesPerPixel` is set), and a stretch at the closest zooms is a line.
 */
export function segmentDrawing(given: readonly ClipSegment[], isSamples: boolean): SegmentDrawing {
  const segments = given
    .filter(({ pixelStart, pixelEnd }) => pixelEnd > pixelStart)
    .map((segment) => {
      const { start, end, pixelStart, pixelEnd } = segment;
      const samplesPerPixel = (end - start) / (pixelEnd - pixelStart);
      // A zoom worked out from two pixels can be a hair above the last one with a line.
      const zoom = samplesPerPixel * (1 - ROUNDING);
      const isLine = isSamples && sampleLineZoom(1, zoom) !== undefined;
      return { ...segment, samplesPerPixel, isLine };
    });
  const positionAt = segmentPosition(segments);
  const drawnTo = segments.length > 0 ? segments[segments.length - 1].pixelEnd : 0;
  return {
    lines: (from, to) => segments.filter((s) => s.isLine && s.pixelEnd > from && s.pixelStart < to),
    peaksUnder(from, to) {
      if (from >= drawnTo || segmentAt(segments, from, 'pixelEnd').isLine) return undefined;
      return {
        start: Math.floor(positionAt(from) + ROUNDING),
        end: Math.ceil(positionAt(to) - ROUNDING),
      };
    },
  };
}
