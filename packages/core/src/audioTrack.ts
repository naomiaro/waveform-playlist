import type { Fade } from './types';
import type { PanLaw } from './panLaw';
import type { RenderMode, SpectrogramConfig, ColorMapValue } from './types/spectrogram';
import { createClipFromSeconds, createTrack } from './types/clip';
import {
  clipSourceDuration,
  clipTimeLimitMessage,
  clipTimeOverLimit,
  fitClipToSource,
} from './clipTime';
import { SOURCE_END_TOLERANCE_UNITS } from './sourceEndTolerance';
import { shownValue } from './shownValue';
import { isPositiveFinite } from './positiveFinite';
import { createClipId } from './ids';
import type { ClipId, TrackId } from './ids';
import type {
  AudioClip,
  ClipSource,
  LoadingAudioClip,
  ArrangementTrack,
  Timebase,
  WaveformDataObject,
} from './types/clip';

export interface AudioTrackOptions {
  /** Track id. Default: generated. An empty string counts as none. */
  id?: TrackId;
  /** Id of the clip. Default: generated. An empty string counts as none. */
  clipId?: ClipId;
  /** Track name. Default: the file name of `src` without its extension, else 'Untitled'. */
  name?: string;
  /** The audio to load. A string is a URL; a Blob or File is keyed by identity. */
  src?: ClipSource;
  /** Audio already in memory. With `src` too, the clip is an `AudioClip` that records `src`. */
  audioBuffer?: AudioBuffer;
  /** Pre-computed peaks. Without `src` or `audioBuffer`, the clip is built from these alone. */
  waveformData?: WaveformDataObject;
  /** Position on the timeline, in seconds. Default 0. */
  start?: number;
  /** Duration in seconds. Default: the rest of the source after `offset`. */
  duration?: number;
  /** Start within the source, in seconds. Default 0. */
  offset?: number;
  fadeIn?: Fade;
  fadeOut?: Fade;
  /** Clip gain. Default 1. */
  gain?: number;
  color?: string;
  muted?: boolean;
  soloed?: boolean;
  volume?: number;
  pan?: number;
  /** The pan law the track enters with. Default: 'auto', decided by its first decoded audio. */
  panLaw?: PanLaw;
  /** What places its clips. Default: see `ClipTrack.timebase`. */
  timebase?: Timebase;
  renderMode?: RenderMode;
  spectrogramConfig?: SpectrogramConfig;
  spectrogramColorMap?: ColorMapValue;
}

function checkNonNegative(name: string, value: number | undefined): void {
  if (value !== undefined && !(Number.isFinite(value) && value >= 0)) {
    throw new Error(`audioTrack: ${name} must be a finite number of seconds, 0 or more`);
  }
}

function checkOptions(options: AudioTrackOptions): void {
  checkNonNegative('start', options.start);
  checkNonNegative('offset', options.offset);
  const { duration } = options;
  if (duration !== undefined && !isPositiveFinite(duration)) {
    throw new Error('audioTrack: duration must be a positive finite number of seconds');
  }
}

function decodeName(name: string): string {
  try {
    return decodeURIComponent(name);
  } catch {
    return name; // a malformed sequence keeps the raw name
  }
}

function defaultName(src: ClipSource | undefined): string {
  const raw =
    typeof src === 'string'
      ? src
      : typeof File !== 'undefined' && src instanceof File
        ? src.name
        : '';
  if (/^(data|blob):/i.test(raw)) return 'Untitled';
  const path = raw.split(/[?#]/)[0];
  const file = path.slice(path.lastIndexOf('/') + 1);
  const dot = file.lastIndexOf('.');
  const base = dot > 0 ? file.slice(0, dot) : file;
  return decodeName(base) || 'Untitled';
}

/**
 * Duration in seconds to build the clip with (`fitClipToSource`). An offset
 * at or past the end of the audio throws; a duration that runs past the end
 * is cut to it, with a warning when it is more than a sample past.
 */
function fitToAudio(
  name: string,
  start: number,
  offset: number,
  duration: number | undefined,
  sourceDuration: number
): number {
  const fitted = fitClipToSource({ start, offset, duration }, sourceDuration);
  if (!fitted) throw new Error('audioTrack: offset is past the end of the audio');
  if (fitted.overrunUnits > SOURCE_END_TOLERANCE_UNITS) {
    console.warn(
      `[waveform-playlist] audioTrack: offset + duration of "${name}" runs past the end of the audio; the clip is cut to the end.`
    );
  }
  return fitted.duration;
}

function buildLoadingClip(
  id: ClipId,
  src: ClipSource,
  name: string,
  options: AudioTrackOptions
): LoadingAudioClip {
  const given = {
    start: options.start,
    duration: options.duration,
    offset: options.offset,
    gain: options.gain,
    fadeIn: options.fadeIn,
    fadeOut: options.fadeOut,
    color: options.color,
    waveformData: options.waveformData,
  };
  const present = Object.entries(given).filter(([, value]) => value !== undefined);
  return { id, src, name, ...Object.fromEntries(present) };
}

function buildClip(options: AudioTrackOptions, name: string): AudioClip | LoadingAudioClip {
  const { audioBuffer, waveformData, start = 0, offset = 0, duration } = options;
  const src = options.src || undefined; // '' counts as none
  const id = options.clipId || createClipId();
  if (src !== undefined && !audioBuffer) return buildLoadingClip(id, src, name, options);
  if (!audioBuffer && !waveformData) {
    throw new Error('audioTrack: give src, audioBuffer or waveformData');
  }
  const sourceDuration = clipSourceDuration({ audioBuffer, waveformData }) ?? 0;
  // Not an offset past the end: a length that cannot be measured against.
  if (!(Number.isFinite(sourceDuration) && sourceDuration >= 0)) {
    throw new Error(
      `audioTrack: the length of the audio must be a finite number of seconds, 0 or more, got ${shownValue(sourceDuration)}`
    );
  }
  const clipSeconds = fitToAudio(name, start, offset, duration, sourceDuration);
  // Checked here too, so the error names the function the app called.
  const times = { start, offset, duration: clipSeconds };
  const overLimit = clipTimeOverLimit(times);
  if (overLimit !== null) {
    throw new RangeError('audioTrack: ' + clipTimeLimitMessage(overLimit, times));
  }
  const clip = createClipFromSeconds({
    audioBuffer,
    waveformData,
    start,
    offset,
    duration: clipSeconds,
    name,
    gain: options.gain,
    fadeIn: options.fadeIn,
    fadeOut: options.fadeOut,
    color: options.color,
    src,
  });
  return { ...clip, id };
}

/**
 * Builds a track whose one clip names its audio. With `src` and no
 * `audioBuffer` the clip is a `LoadingAudioClip` (audio not loaded yet); with
 * `audioBuffer`, or `waveformData` and no `src`, it is an `AudioClip` built now.
 * A duration that runs past the end of the audio is cut to it, with a warning.
 */
export function audioTrack(options: AudioTrackOptions): ArrangementTrack {
  checkOptions(options);
  const name = options.name ?? defaultName(options.src);
  const clip = buildClip(options, name);
  const base = createTrack({
    name,
    timebase: options.timebase,
    muted: options.muted,
    soloed: options.soloed,
    volume: options.volume,
    pan: options.pan,
    spectrogramConfig: options.spectrogramConfig,
    spectrogramColorMap: options.spectrogramColorMap,
    color: options.color,
  });
  const track: ArrangementTrack = {
    ...base,
    id: options.id || base.id,
    clips: [clip],
    renderMode: options.renderMode,
    ...(options.panLaw !== undefined && { panLaw: options.panLaw }),
  };
  return track;
}
