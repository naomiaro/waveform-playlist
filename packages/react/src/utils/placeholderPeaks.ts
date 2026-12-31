/**
 * placeholderPeaks
 *
 * The drawing record of a clip whose audio or notes are still loading (#812). It is a
 * `ClipPeaks` with `isPlaceholder: true` and exists nowhere else: no tracks
 * array holds a clip for it. The caller finds it by `clipId`.
 *
 * Drawn from the loading clip's own `waveformData` when it has usable ones
 * (blank at a zoom finer than they reach), else an empty box as long as its
 * `duration`. `null` when neither gives a length, or when a time is not a
 * usable number. Its sample positions and `sampleRate` are at
 * the context's rate, whatever the rate of the peaks.
 */
import {
  clipPixelWidth,
  clipSourceSamples,
  drawnChannelCount,
  loadingClipSpan,
  peaksReachZoom,
  usableWaveformData,
} from '@waveform-playlist/core';
import type { LoadingClip, TimelineAxis } from '@waveform-playlist/core';
import type WaveformData from 'waveform-data';
import type { ClipPeaks, TrackClipPeaks } from '../WebAudioProvider';
import { clipSpanSamples, drawsClipsAlike } from './axisSamples';
import { extractFromOwnWaveformData, extractOnAxis, withDrawnRows } from './derivePeaks';
import { warnCoarsePeaks } from './givenPeaks';

export interface PlaceholderPeaksOptions {
  /** Where it is drawn, with the context's rate. */
  axis: TimelineAxis;
  /** The zoom its peaks are chosen for: core's `firstTempoZoom` of the axis. */
  zoom: number;
  mono: boolean;
  /** Its audio, once there, is drawn where its own peaks end. */
  regeneratePeaks: boolean;
}

interface MemoEntry {
  trackName: string;
  options: PlaceholderPeaksOptions;
  result: ClipPeaks | null;
}

// The last result per loading-clip object: the provider asks again on every
// derivation and a new object would redraw the row.
const memo = new WeakMap<LoadingClip, MemoEntry>();

function sameOptions(a: PlaceholderPeaksOptions, b: PlaceholderPeaksOptions): boolean {
  return (
    drawsClipsAlike(a.axis, b.axis) &&
    a.zoom === b.zoom &&
    a.mono === b.mono &&
    a.regeneratePeaks === b.regeneratePeaks
  );
}

function build(
  clip: LoadingClip,
  trackName: string,
  options: PlaceholderPeaksOptions
): ClipPeaks | null {
  // The context's rate: the audio is decoded at it, so that is the rate of
  // the loaded clip this record stands in for (B1, #812), also for peaks at
  // another rate. Where the box lies is core's `loadingClipSpan`, the span the
  // engine's moves and trims collide with (#859); null when its length is
  // not known (no duration, no usable peaks) or a time is not usable.
  const { axis, zoom, mono } = options;
  const rate = axis.sampleRate;
  const span = loadingClipSpan(clip);
  if (!span || span.end === null) return null;
  // The box in seconds, then in samples of the view, as a loaded clip's is.
  const times = { start: span.start, duration: span.end - span.start, offset: clip.offset ?? 0 };
  const { startSample, durationSamples } = clipSpanSamples(times, axis);
  const { offsetSamples, durationSamples: sourceSamples } = clipSourceSamples(times, rate);
  const wdata = usableWaveformData(clip) as WaveformData | undefined;

  // Cut from the file's own sample positions, as for a loaded clip drawn
  // from its own peaks: blank at a zoom they do not reach.
  const reaches = wdata && peaksReachZoom(wdata, zoom, rate);
  if (wdata && !reaches && !options.regeneratePeaks) {
    warnCoarsePeaks(wdata, rate, clip, true); // its audio is still to come
  }
  const drawn = !reaches
    ? undefined
    : axis.timebase === 'beats'
      ? extractOnAxis(times, axis, { data: wdata }, { samplesPerPixel: zoom, mono })
      : extractFromOwnWaveformData(times, wdata, {
          samplesPerPixel: zoom,
          sampleRate: rate,
          mono,
          fitWidth: clipPixelWidth(startSample, durationSamples, zoom),
        });
  const channels = drawnChannelCount({ mono, peaksChannels: wdata?.channels });
  const peaks = withDrawnRows(drawn ?? { length: 0, data: [], bits: 16 }, channels);

  return {
    clipId: clip.id,
    clipName: clip.name,
    trackName,
    peaks,
    startSample,
    durationSamples,
    offsetSamples,
    sourceSamples,
    sampleRate: rate,
    fadeIn: clip.fadeIn,
    fadeOut: clip.fadeOut,
    gain: clip.gain,
    isPlaceholder: true,
  };
}

export function placeholderPeaks(
  clip: LoadingClip,
  trackName: string,
  options: PlaceholderPeaksOptions
): ClipPeaks | null {
  const hit = memo.get(clip);
  if (hit && hit.trackName === trackName && sameOptions(hit.options, options)) return hit.result;
  const result = build(clip, trackName, options);
  memo.set(clip, { trackName, options: { ...options }, result });
  return result;
}

/** The end in seconds of the last placeholder record of `rows`, 0 when there is none. */
export function placeholdersEnd(rows: readonly TrackClipPeaks[]): number {
  let end = 0;
  for (const row of rows) {
    for (const record of row) {
      if (!record.isPlaceholder || !record.sampleRate) continue;
      end = Math.max(end, (record.startSample + record.durationSamples) / record.sampleRate);
    }
  }
  return end;
}
