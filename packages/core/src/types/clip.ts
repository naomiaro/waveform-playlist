/**
 * Clip-Based Model Types
 *
 * These types support a professional multi-track editing model where:
 * - Each track can contain multiple audio clips
 * - Clips can be positioned anywhere on the timeline
 * - Clips have independent trim points (offset/duration)
 * - Gaps between clips are silent
 * - Clips on a track do not overlap: an arrangement refuses a track that enters with
 *   clips that do, and an edit that adds an overlap (#859)
 */

import { Fade } from './index';
import type { RenderMode, SpectrogramConfig, ColorMapValue } from './spectrogram';
import type { PanLaw } from '../panLaw';
import {
  clipPastSourceMessage,
  clipRunsPastSource,
  clipSourceDuration,
  clipTimeLimitMessage,
  clipTimeOverLimit,
  clipTimeSeconds,
  clipTimeUnits,
} from '../clipTime';

/**
 * WaveformData object from waveform-data.js library.
 * Supports resample() and slice() for dynamic zoom levels.
 * See: https://github.com/bbc/waveform-data.js
 */
export interface WaveformDataObject {
  /** Sample rate of the original audio */
  readonly sample_rate: number;
  /** Number of audio samples per pixel */
  readonly scale: number;
  /** Length of waveform data in pixels */
  readonly length: number;
  /** Bit depth (8 or 16) */
  readonly bits: number;
  /** Duration in seconds */
  readonly duration: number;
  /** Number of channels */
  readonly channels: number;
  /** Get channel data */
  channel: (index: number) => {
    min_array: () => number[];
    max_array: () => number[];
  };
  /** Resample to different scale */
  resample: (options: { scale: number } | { width: number }) => WaveformDataObject;
  /** Slice a portion of the waveform */
  slice: (
    options: { startTime: number; endTime: number } | { startIndex: number; endIndex: number }
  ) => WaveformDataObject;
}

/**
 * Represents a single audio clip on the timeline
 *
 * Its times are SECONDS, and they do not depend on a sample rate: `start` is
 * a place on the timeline, `offset` and `duration` are places in the clip's
 * audio. Compare them on the clip-time grid (`clipTimeUnits`, `clipEndUnits`)
 * and derive sample counts where a rate is known (`clipTimelineSamples`,
 * `clipSourceSamples`), never by dividing or multiplying by a rate yourself.
 *
 * Clips can be created with just waveformData (for instant visual rendering).
 * To draw peaks while the audio loads, give the arrangement a loading clip
 * (`audioTrack({ src, waveformData })`): it is fitted to the audio when that
 * arrives. A clip built from peaks alone without a `duration` plays the
 * peaks' length, usually some samples past the decoded audio; given its
 * `audioBuffer` later, the arrangement refuses it as running past its source.
 */
export interface AudioClip {
  /** Unique identifier for this clip */
  readonly id: string;

  /**
   * The audio buffer containing the audio data, and the clip's source: when
   * it is given, the source's length is its duration.
   * Optional for peaks-first rendering (see `audioTrack({ src, waveformData })`).
   * Required for an audio clip to play (a MIDI clip has none: it plays its notes).
   */
  readonly audioBuffer?: AudioBuffer;

  /**
   * Position on the timeline where this clip starts, in seconds. A cached
   * projection of `startTick` when that is present.
   */
  readonly start: number;

  /**
   * Position on timeline in ticks (authoritative when present).
   * When set, `start` is recomputed from it after a tempo change.
   * Optional: the engine gives a clip without one a tick when it enters.
   */
  readonly startTick?: number;

  /** How much of the audio plays, in seconds */
  readonly duration: number;

  /** Where in the audio playing starts, in seconds: the "trim start" point */
  readonly offset: number;

  /**
   * Length of the whole source, in seconds (the bound of a right trim). With
   * an `audioBuffer` it is the buffer's duration (an arrangement stores it
   * over any declared one); without one, a declared value is kept, else the
   * peaks' (core's `clipSourceDuration` reads them in that order), and an
   * arrangement stores the clip's end in the source for a clip with none of
   * them (or with peaks of no usable length).
   * The arrangement checks a declared value, also beside a buffer, as a finite
   * number of 0 or more; the factory ignores one given beside a buffer
   * without checking it.
   */
  readonly sourceDuration: number;

  /** Optional fade in effect */
  readonly fadeIn?: Fade;

  /** Optional fade out effect */
  readonly fadeOut?: Fade;

  /** Clip-specific gain/volume multiplier (0.0 to 1.0+) */
  readonly gain: number;

  /** Optional label/name for this clip */
  readonly name?: string;

  /** Optional color for visual distinction */
  readonly color?: string;

  /**
   * Pre-computed waveform data from waveform-data.js library.
   * When provided, the library will use this instead of computing peaks from the audioBuffer.
   * Supports resampling to different zoom levels and slicing for clip trimming.
   * Load with: `const waveformData = await loadWaveformData('/path/to/peaks.dat')`
   */
  readonly waveformData?: WaveformDataObject;

  /**
   * MIDI note data — when present, this clip plays MIDI instead of audio.
   * The playout adapter uses this field to detect MIDI clips and route them
   * to MidiToneTrack (PolySynth) instead of ToneTrack (AudioBufferSourceNode).
   */
  readonly midiNotes?: readonly MidiNoteData[];

  /** MIDI channel (0-indexed). Channel 9 = GM percussion. */
  readonly midiChannel?: number;

  /** MIDI program number (0-127). GM instrument number for SoundFont playback. */
  readonly midiProgram?: number;

  /** The source this clip's audio came from (a URL, Blob or File), when it is known. */
  readonly src?: ClipSource;
}

/** What a loading clip names. A string is a URL; a Blob or File is keyed by identity. */
export type ClipSource = string | Blob;

/**
 * A clip whose audio is not loaded yet. Times are in seconds; whatever loads
 * `src` turns it into an `AudioClip` with the same times.
 */
export interface LoadingClip {
  /** Unique identifier for this clip */
  readonly id: string;

  /** The audio to load */
  readonly src: ClipSource;

  /** Position on the timeline, in seconds. Default 0. */
  readonly start?: number;

  /** Duration in seconds. Default: the rest of the source after `offset`, on the grid. */
  readonly duration?: number;

  /** Start within the source, in seconds. Default 0. */
  readonly offset?: number;

  readonly name?: string;
  readonly gain?: number;
  readonly fadeIn?: Fade;
  readonly fadeOut?: Fade;
  readonly color?: string;

  /** Pre-computed peaks, drawn while the audio loads */
  readonly waveformData?: WaveformDataObject;
}

/**
 * The fields of a track that say how it is drawn, not how it plays. An
 * adapter is never given them (`PlayoutTrack`), and the engine makes no
 * adapter call for a change of these fields alone: on the native transport an
 * `updateTrack` stops the track's playing sources (silent until its next
 * clip), so a render-mode choice during playback silenced it (review of
 * #930). The one list; the engine reads it.
 */
export const TRACK_VIEW_FIELDS = [
  'name',
  'color',
  'height',
  'renderMode',
  'spectrogramConfig',
  'spectrogramColorMap',
] as const satisfies readonly (keyof ClipTrack)[];

/** A field of `TRACK_VIEW_FIELDS`. */
export type TrackViewField = (typeof TRACK_VIEW_FIELDS)[number];

/** A track as a playout adapter is given it: a `ClipTrack` without the view fields. */
export type PlayoutTrack = Omit<ClipTrack, TrackViewField>;

/** A track whose clips are loaded (`AudioClip`) or not loaded yet (`LoadingClip`). */
export type ArrangementTrack = Omit<ClipTrack, 'clips'> & {
  readonly clips: readonly (AudioClip | LoadingClip)[];
};

/**
 * True for a clip whose audio is still to be loaded: it names a `src` and
 * has neither an `audioBuffer` nor `midiNotes`. A clip with peaks, no audio
 * and no `src` is a loaded clip without audio.
 */
export function isLoadingClip(clip: AudioClip | LoadingClip): clip is LoadingClip {
  const held = clip as Partial<AudioClip>;
  return clip.src != null && held.audioBuffer == null && held.midiNotes == null;
}

/** What a track holds: audio clips or MIDI clips. A track never holds both. */
export type TrackKind = 'audio' | 'midi';

/**
 * Represents a track containing multiple clips of one kind
 */
export interface ClipTrack {
  /** Unique identifier for this track */
  readonly id: string;

  /**
   * What the track holds. Every clip on an audio track is an audio clip and
   * every clip on a MIDI track has `midiNotes`; the engine throws on a track
   * that breaks this. An empty track has a kind too, which decides what may be
   * recorded or added to it. A MIDI track is drawn as a piano roll.
   */
  readonly kind: TrackKind;

  /** Display name for this track */
  readonly name: string;

  /** Array of audio clips on this track */
  readonly clips: readonly AudioClip[];

  /** Whether this track is muted */
  readonly muted: boolean;

  /** Whether this track is soloed */
  readonly soloed: boolean;

  /** Track volume (0.0 to 1.0+) */
  readonly volume: number;

  /** Stereo pan (-1.0 = left, 0 = center, 1.0 = right) */
  readonly pan: number;

  /**
   * The pan law this track enters with (default `'auto'`: decided by its
   * first decoded audio). While the track is in an arrangement, the
   * arrangement's mixer holds the value (#684).
   */
  readonly panLaw?: PanLaw;

  /** Optional track color for visual distinction */
  readonly color?: string;

  /** Track height in pixels (for UI) */
  readonly height?: number;

  /** Visualization render mode. Default: 'waveform' */
  readonly renderMode?: RenderMode;

  /** Per-track spectrogram configuration (FFT size, window, frequency scale, etc.) */
  readonly spectrogramConfig?: SpectrogramConfig;

  /** Per-track spectrogram color map name or custom color array */
  readonly spectrogramColorMap?: ColorMapValue;
}

/**
 * Options for creating a new audio clip.
 *
 * Either `audioBuffer`, or `sourceDuration`, or `waveformData` must be
 * provided: one of them says how long the source is. `waveformData` without
 * `audioBuffer` draws the peaks before the audio is there.
 */
export interface CreateClipOptionsSeconds {
  /** Audio buffer - optional for peaks-first rendering */
  audioBuffer?: AudioBuffer;
  /** Position on the timeline, in seconds */
  start: number;
  /** Timeline position in ticks (optional) */
  startTick?: number;
  /** Defaults to the rest of the source after `offset` (`sourceDuration - offset`), in seconds */
  duration?: number;
  /** Defaults to 0, in seconds */
  offset?: number;
  /** Defaults to 1.0 */
  gain?: number;
  name?: string;
  color?: string;
  fadeIn?: Fade;
  fadeOut?: Fade;
  /** Pre-computed waveform data from waveform-data.js (e.g., from BBC audiowaveform) */
  waveformData?: WaveformDataObject;
  /**
   * Length of the source in seconds - required if neither audioBuffer nor waveformData is given.
   * Ignored when `audioBuffer` is given: the buffer is the source (#1096).
   */
  sourceDuration?: number;
  /** MIDI note data — passed through to the created AudioClip */
  midiNotes?: readonly MidiNoteData[];
  /** MIDI channel (0-indexed). Channel 9 = GM percussion. */
  midiChannel?: number;
  /** MIDI program number (0-127). GM instrument for SoundFont playback. */
  midiProgram?: number;
  /** The source the audio came from, when it is known */
  src?: ClipSource;
}

/**
 * Options for creating a new audio clip from a tick position.
 * `startTick` is authoritative; `start` is derived from it.
 *
 * Provide either:
 * - ticksToSeconds callback (for variable-tempo / multi-tempo), or
 * - bpm + ppqn (for single-tempo convenience)
 */
export interface CreateClipOptionsTicks extends Omit<CreateClipOptionsSeconds, 'start'> {
  startTick: number;
  ticksToSeconds?: (tick: number) => number;
  bpm?: number;
  ppqn?: number;
}

/** Options `createClipFromTicks` took as sample counts. Left unread, they give a clip of the whole source. */
const OLD_TICK_CLIP_OPTIONS = ['durationSamples', 'offsetSamples', 'sourceDurationSamples'];

export function createClipFromTicks(options: CreateClipOptionsTicks): AudioClip {
  const { startTick, ticksToSeconds, bpm, ppqn, ...rest } = options;

  // A name that is undefined or null is not given, as for a clip's optional numbers.
  const given: Record<string, unknown> = { ...options };
  const old = OLD_TICK_CLIP_OPTIONS.find((name) => given[name] != null);
  if (old !== undefined) {
    throw new TypeError(
      `createClipFromTicks: ${old} is no longer an option; pass duration, offset and sourceDuration in seconds`
    );
  }

  if (startTick < 0) {
    throw new Error('createClipFromTicks: startTick must be non-negative');
  }

  let toSeconds: (tick: number) => number;
  if (ticksToSeconds) {
    toSeconds = ticksToSeconds;
  } else if (bpm !== undefined && ppqn !== undefined) {
    toSeconds = (tick: number) => (tick * 60) / (ppqn * bpm);
  } else {
    throw new Error(
      'createClipFromTicks: either ticksToSeconds callback or both bpm and ppqn are required'
    );
  }

  return buildClip({ ...rest, start: toSeconds(startTick), startTick }, 'createClipFromTicks');
}

/**
 * Options for creating a new track
 */
export interface CreateTrackOptions {
  name: string;
  /** What the track holds. Default: 'audio'. */
  kind?: TrackKind;
  clips?: readonly AudioClip[];
  muted?: boolean;
  soloed?: boolean;
  volume?: number;
  pan?: number;
  color?: string;
  height?: number;
  spectrogramConfig?: SpectrogramConfig;
  spectrogramColorMap?: ColorMapValue;
}

/**
 * Creates a new AudioClip. Times are seconds and are kept as given.
 *
 * Without an `audioBuffer` (peaks first, MIDI) the length of the source comes
 * from `sourceDuration`, else from `waveformData.duration`. Without a
 * `duration` the clip plays the rest of the source after `offset`.
 *
 * @throws RangeError when the start, the offset, the end (`start + duration`)
 * or the end in the source (`offset + duration`) is at or past
 * `CLIP_TIME_LIMIT_SECONDS` (2^22 s), when no `duration` is given and the
 * `offset` is at or past the end of the source (the clip would have no
 * length), and when a given `duration` runs past the end of the source
 * (`offset + duration`, more than a sample at 44100 Hz past it).
 * @throws TypeError for a MIDI clip (`midiNotes`) given an `audioBuffer`: its
 * notes are its source.
 */
export function createClipFromSeconds(options: CreateClipOptionsSeconds): AudioClip {
  return buildClip(options, 'createClipFromSeconds');
}

/**
 * The default duration: the rest of the source after the offset, on the grid
 * (as `audioTrack` and a loading clip have it). An offset at or past the end
 * of the source leaves no length, which is refused.
 */
function restOfSource(offset: number, sourceDuration: number, caller: string): number {
  const remaining = clipTimeUnits(sourceDuration) - clipTimeUnits(offset);
  // A value that is not a number gives NaN, which the arrangement refuses as it is.
  if (remaining <= 0) {
    throw new RangeError(
      `${caller}: offset ${String(offset)} is at or past the end of the source ` +
        `(${String(sourceDuration)} s); give a duration, or an offset inside the source`
    );
  }
  return clipTimeSeconds(remaining);
}

/** Both factories' clip; `caller` begins each error message. */
function buildClip(options: CreateClipOptionsSeconds, caller: string): AudioClip {
  const {
    audioBuffer,
    start,
    startTick,
    offset = 0,
    gain = 1.0,
    name,
    color,
    fadeIn,
    fadeOut,
    waveformData,
    midiNotes,
    midiChannel,
    midiProgram,
    src,
  } = options;

  // A MIDI clip's source is its notes, not a buffer (#1096).
  if (midiNotes != null && audioBuffer != null) {
    throw new TypeError(`${caller}: a MIDI clip takes no audioBuffer; its notes are its source`);
  }
  // The source's length, from its one owner: the buffer, else the declared
  // length, else the peaks (#1096).
  const sourceDuration = clipSourceDuration({
    audioBuffer,
    sourceDuration: options.sourceDuration,
    waveformData,
  });
  if (sourceDuration === undefined) {
    throw new Error(
      `${caller}: sourceDuration is required when audioBuffer is not provided (can use waveformData.duration)`
    );
  }

  if (audioBuffer && waveformData && audioBuffer.sampleRate !== waveformData.sample_rate) {
    console.warn(
      '[waveform-playlist] "' +
        (name ?? 'unnamed') +
        '": pre-computed peaks at ' +
        waveformData.sample_rate +
        ' Hz do not match decoded audio at ' +
        audioBuffer.sampleRate +
        ' Hz: WebAudioProvider draws them scaled to the clip, <daw-editor> draws the waveform from the audio instead'
    );
  }

  const duration = options.duration ?? restOfSource(offset, sourceDuration, caller);
  const overLimit = clipTimeOverLimit({ start, offset, duration });
  if (overLimit !== null) {
    throw new RangeError(
      `${caller}: ` + clipTimeLimitMessage(overLimit, { start, offset, duration })
    );
  }
  if (clipRunsPastSource({ start, offset, duration }, sourceDuration)) {
    throw new RangeError(
      `${caller}: ${clipPastSourceMessage({ offset, duration }, sourceDuration)}; ` +
        'give a shorter duration, or none to play the rest of the source'
    );
  }

  return {
    id: generateId(),
    audioBuffer,
    start,
    startTick,
    duration,
    offset,
    sourceDuration,
    gain,
    name,
    color,
    fadeIn,
    fadeOut,
    waveformData,
    midiNotes,
    midiChannel,
    midiProgram,
    ...(src !== undefined ? { src } : {}),
  };
}

/**
 * Creates a new ClipTrack with sensible defaults
 */
export function createTrack(options: CreateTrackOptions): ClipTrack {
  const {
    name,
    kind = 'audio',
    clips = [],
    muted = false,
    soloed = false,
    volume = 1.0,
    pan = 0,
    color,
    height,
    spectrogramConfig,
    spectrogramColorMap,
  } = options;

  return {
    id: generateId(),
    kind,
    name,
    clips,
    muted,
    soloed,
    volume,
    pan,
    color,
    height,
    spectrogramConfig,
    spectrogramColorMap,
  };
}

/**
 * Generates a unique ID for clips and tracks
 */
function generateId(): string {
  return `${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
}

/**
 * MIDI note data for clips that play MIDI instead of audio.
 * When present on an AudioClip, the clip is treated as a MIDI clip
 * by the playout adapter.
 */
export interface MidiNoteData {
  /** MIDI note number (0-127) */
  readonly midi: number;
  /** Note name in scientific pitch notation ("C4", "G#3") */
  readonly name: string;
  /** Start time in seconds, relative to clip start */
  readonly time: number;
  /** Duration in seconds */
  readonly duration: number;
  /** Velocity (0-1 normalized) */
  readonly velocity: number;
  /** MIDI channel (0-indexed). Channel 9 = GM percussion. Enables per-note routing in flattened tracks. */
  readonly channel?: number;
}
