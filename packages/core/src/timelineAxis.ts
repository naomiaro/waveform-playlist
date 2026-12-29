/**
 * What a timeline spaces evenly, and with it every step between a place in the song
 * and a pixel. Time is built in (`timeAxis`). Even bars (`beatsAxis`, a file of its own)
 * are only in the bundle of an app that names them: nothing here or in the views may
 * import them.
 */
import { clipPixelWidth } from './clipTimeHelpers';
import type { ClipSegment } from './clipSegments';
import { clipTimelineSamples } from './clipTime';
import type { TempoChange } from './musicalTime';
import { tempoOf, type SongTempo } from './tempoMap';
import type { Timebase } from './types';

/** What an axis is worked out from. */
export interface TimelineAxisView {
  /** The song's tempos (`musicalTime.tempos`). */
  readonly tempos: readonly TempoChange[];
  /** The view's sample rate, which `samplesPerPixel` counts in. */
  readonly sampleRate: number;
  /** The zoom. On an axis of even bars, the zoom at 120 bpm. */
  readonly samplesPerPixel: number;
}

/** The place of a clip on the timeline, in seconds. Not exported from the package. */
export interface PlacedClip {
  readonly start: number;
  readonly duration: number;
}

/**
 * The places of a timeline, for one song at one zoom. It never changes: another
 * tempo or zoom gives another object. The functions need no `this`. The four
 * conversions do not round.
 */
export interface TimelineAxis {
  /** The view's sample rate. */
  readonly sampleRate: number;
  /** The zoom it was made for; with even bars, the zoom at 120 bpm. */
  readonly samplesPerPixel: number;
  /** What it spaces evenly, which is also what an audio track without a `timebase` keeps at a tempo change. */
  readonly timebase: Timebase;
  readonly pixelAtSeconds: (seconds: number) => number;
  readonly secondsAtPixel: (pixel: number) => number;
  /** Beats are quarter notes from 0. */
  readonly pixelAtBeat: (beat: number) => number;
  readonly beatAtPixel: (pixel: number) => number;
  /** The whole pixels a clip is drawn on. Clips that touch in time have boxes that touch. */
  readonly clipBox: (clip: PlacedClip) => { readonly left: number; readonly width: number };
  /**
   * The stretches a clip is drawn in where its pixels are of different lengths, and
   * undefined where one zoom does for all of it. The pixels count from the clip's start.
   * `positionAt` gives the positions their unit, from seconds after the clip's start
   * (left out: those seconds), and `length` is where the clip ends in that unit.
   */
  readonly clipSegments: (
    clip: PlacedClip,
    positionAt?: (seconds: number) => number,
    length?: number
  ) => ClipSegment[] | undefined;
}

/** What to space evenly: `timeAxis` or `beatsAxis`. */
export interface TimelineAxisKind {
  readonly timebase: Timebase;
  readonly create: (view: TimelineAxisView) => TimelineAxis;
}

/** Time is spaced evenly, and beats lie as close as the tempo puts them. */
export const timeAxis: TimelineAxisKind = {
  timebase: 'seconds',
  create({ tempos, sampleRate, samplesPerPixel }) {
    // Not before a beat is asked for: a timeline of minutes reads no tempo.
    let song: SongTempo | undefined;
    const tempo = () => (song ??= tempoOf({ tempos }));
    const pixelAtSeconds = (seconds: number) => (seconds * sampleRate) / samplesPerPixel;
    const secondsAtPixel = (pixel: number) => (pixel * samplesPerPixel) / sampleRate;
    return {
      sampleRate,
      samplesPerPixel,
      timebase: 'seconds',
      pixelAtSeconds,
      secondsAtPixel,
      pixelAtBeat: (beat) => pixelAtSeconds(tempo().beatToSeconds(beat)),
      beatAtPixel: (pixel) => tempo().secondsToBeat(secondsAtPixel(pixel)),
      clipBox(clip) {
        const { startSample, durationSamples } = clipTimelineSamples(clip, sampleRate);
        return {
          left: Math.floor(startSample / samplesPerPixel),
          width: clipPixelWidth(startSample, durationSamples, samplesPerPixel),
        };
      },
      clipSegments: () => undefined,
    };
  },
};

/**
 * How far `pixels` take something at `from`, in seconds: on even bars a pixel is longer
 * where the tempo is slower.
 */
export const secondsMoved = (axis: TimelineAxis, from: number, pixels: number): number =>
  axis.timebase === 'seconds' || pixels === 0
    ? axis.secondsAtPixel(pixels)
    : axis.secondsAtPixel(axis.pixelAtSeconds(from) + pixels) - from;

/**
 * How many samples of the view a pixel holds: on even bars, where the song has its first
 * tempo. The zoom to choose and cut a clip's peaks for.
 */
export function firstTempoZoom(axis: TimelineAxis, tempos: readonly TempoChange[]): number {
  if (axis.timebase === 'seconds') return axis.samplesPerPixel;
  const zoom = (60 * axis.sampleRate) / (tempoOf({ tempos }).bpmAt(0) * axis.pixelAtBeat(1));
  // A whole zoom that is a hair off would be rounded up to the next one by who cuts peaks.
  const whole = Math.round(zoom);
  return Math.abs(zoom - whole) < whole * 1e-12 ? whole : zoom;
}

/** Whether a pixel is as long on both: neither the zoom nor what is spaced evenly has changed. */
export const isSameZoom = (a: TimelineAxis, b: TimelineAxis): boolean =>
  a.timebase === b.timebase &&
  a.samplesPerPixel / a.sampleRate === b.samplesPerPixel / b.sampleRate;

/** Of a pixel: the same tempo from another formula puts a time a hair off. */
const SAME_PIXEL = 0.1;

/** Where the tempo can change under a clip: its ends, and those of its stretches. */
function timesUnder(axis: TimelineAxis, clip: PlacedClip): number[] {
  const segments = axis.clipSegments(clip) ?? [];
  const { start, duration } = clip;
  return [start, ...segments.map(({ end }) => start + end), start + duration];
}

/**
 * Whether a clip at these times is drawn elsewhere on `now` than on `before`: at another
 * zoom, or on even bars over another tempo. Not after a tempo change past its end. What
 * is held over the view is let go then: it was measured in the pixels of `before`.
 */
export function isMovedOnAxis(clip: PlacedClip, before: TimelineAxis, now: TimelineAxis): boolean {
  if (before === now) return false;
  if (!isSameZoom(before, now)) return true;
  if (now.timebase === 'seconds') return false;
  // Between two of these times neither tempo changes: the same at them is the same between.
  return [before, now].some((axis) =>
    timesUnder(axis, clip).some(
      (seconds) =>
        !(Math.abs(now.pixelAtSeconds(seconds) - before.pixelAtSeconds(seconds)) <= SAME_PIXEL)
    )
  );
}
