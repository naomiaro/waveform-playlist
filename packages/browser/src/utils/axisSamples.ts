import {
  clipTimelineSamples,
  isSameZoom,
  secondsMoved,
  type TimelineAxis,
} from '@waveform-playlist/core';

/** The place of a pixel in samples of the view, without a rounding by way of seconds where time is even. */
export const samplesAtPixel = (axis: TimelineAxis, pixel: number): number =>
  axis.timebase === 'seconds'
    ? pixel * axis.samplesPerPixel
    : axis.secondsAtPixel(pixel) * axis.sampleRate;

/** How far `pixels` take something at sample `from`, in samples of the view. */
export const samplesMoved = (axis: TimelineAxis, from: number, pixels: number): number =>
  axis.timebase === 'seconds'
    ? pixels * axis.samplesPerPixel
    : secondsMoved(axis, from / axis.sampleRate, pixels) * axis.sampleRate;

/** The way back: how many pixels `samples` are for something at sample `from`. */
export const pixelsMoved = (axis: TimelineAxis, from: number, samples: number): number =>
  axis.timebase === 'seconds'
    ? samples / axis.samplesPerPixel
    : axis.pixelAtSeconds((from + samples) / axis.sampleRate) -
      axis.pixelAtSeconds(from / axis.sampleRate);

/**
 * A clip on the timeline in samples of the view. On even bars exact ones, not whole: a clip
 * on a bar line is drawn on the pixel of the line.
 */
export const clipSpanSamples = (clip: { start: number; duration: number }, axis: TimelineAxis) =>
  axis.timebase === 'seconds'
    ? clipTimelineSamples(clip, axis.sampleRate)
    : {
        startSample: clip.start * axis.sampleRate,
        durationSamples: clip.duration * axis.sampleRate,
      };

/** Whether clips are drawn the same on both: with even time a tempo moves none. */
export const drawsClipsAlike = (a: TimelineAxis, b: TimelineAxis): boolean =>
  a === b || (a.timebase === 'seconds' && isSameZoom(a, b));

/** A sample of the view: a whole one, but on even bars, where a beat need not be on one. */
export const viewSample = (axis: TimelineAxis, sample: number): number =>
  axis.timebase === 'seconds' ? Math.round(sample) : sample;

/** Whether a clip is drawn where a move takes it, for its length there: `<Clip drawsOwnMove>`. */
export const drawsOwnMove = (isMidi: boolean, axis: TimelineAxis): boolean =>
  isMidi || axis.timebase === 'beats';

/**
 * The zoom the peaks of a running take are made for, whole samples to a peak: on even
 * bars `zoom` (core's `firstTempoZoom`) is not a whole number.
 */
export const takeZoom = (axis: TimelineAxis, zoom: number): number =>
  axis.timebase === 'seconds' ? axis.samplesPerPixel : Math.ceil(zoom);
