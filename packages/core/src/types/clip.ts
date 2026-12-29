/**
 * Clip-Based Model Types
 *
 * These types support a professional multi-track editing model where:
 * - Each track holds clips of one kind: audio clips or MIDI clips
 * - Clips can be positioned anywhere on the timeline
 * - Clips have independent trim points (offset/duration)
 * - Gaps between clips are silent
 * - Clips on a track do not overlap: an arrangement refuses a track that enters with
 *   clips that do, and an edit that adds an overlap (#859)
 */

import { Fade } from './index';
import type { RenderMode, SpectrogramConfig, ColorMapValue } from './spectrogram';
import type { PanLaw } from '../panLaw';
import { createClipId, createTrackId } from '../ids';
import type { ClipId, TrackId } from '../ids';
import { clipPastSourceMessage, clipRunsPastSource, clipSourceDuration } from '../clipTime';
import { assertClipTimesBelowLimit, restOfSource } from '../clipFactoryChecks';
import { beatProblem } from '../beatTime';
import { tempoChangesProblem, type MusicalTime } from '../musicalTime';
import { tempoProblem } from '../utils/tempoMeterRules';
import { warnOfOldTicks } from '../oldTicks';
import { tempoOf } from '../tempoMap';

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
 * What an audio clip and a MIDI clip have in common. Not exported: a clip is
 * one of the two (`TrackClip`).
 *
 * Its times are SECONDS, and they do not depend on a sample rate: `start` is
 * a place on the timeline, `offset` and `duration` are places in the clip's
 * source. Compare them on the clip-time grid (`clipTimeUnits`, `clipEndUnits`)
 * and derive sample counts where a rate is known (`clipTimelineSamples`,
 * `clipSourceSamples`), never by dividing or multiplying by a rate yourself.
 */
interface BaseClip {
  /** Unique identifier for this clip */
  readonly id: ClipId;

  /**
   * Position on the timeline where this clip starts, in seconds. It places the
   * clip on a track in seconds; on one in beats it is worked out from
   * `startBeat` (`ClipTrack.timebase`).
   */
  readonly start: number;

  /**
   * Position on the timeline in quarter notes from 0. It places the clip on a
   * track in beats, where `start` is worked out from it; on one in seconds it is
   * worked out from `start` (`ClipTrack.timebase`).
   * Optional: an arrangement gives a clip without one its beat when it enters.
   */
  readonly startBeat?: number;

  /** How much of the source plays, in seconds */
  readonly duration: number;

  /** Where in the source playing starts, in seconds: the "trim start" point */
  readonly offset: number;

  /** Length of the whole source, in seconds (the bound of a right trim) */
  readonly sourceDuration: number;

  /** Optional label/name for this clip */
  readonly name?: string;

  /** Optional color for visual distinction */
  readonly color?: string;
}

/**
 * An audio clip on the timeline: it plays a part of its audio.
 *
 * Clips can be created with just waveformData (for instant visual rendering).
 * To draw peaks while the audio loads, give the arrangement a loading clip
 * (`audioTrack({ src, waveformData })`): it is fitted to the audio when that
 * arrives. A clip built from peaks alone without a `duration` plays the
 * peaks' length, usually some samples past the decoded audio; given its
 * `audioBuffer` later, the arrangement refuses it as running past its source.
 */
export interface AudioClip extends BaseClip {
  /**
   * The audio buffer containing the audio data, and the clip's source: when
   * it is given, the source's length is its duration.
   * Optional for peaks-first rendering (see `audioTrack({ src, waveformData })`).
   * Required for the clip to play.
   */
  readonly audioBuffer?: AudioBuffer;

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

  /**
   * Pre-computed waveform data from waveform-data.js library.
   * When provided, the library will use this instead of computing peaks from the audioBuffer.
   * Supports resampling to different zoom levels and slicing for clip trimming.
   * Load with: `const waveformData = await loadWaveformData('/path/to/peaks.dat')`
   */
  readonly waveformData?: WaveformDataObject;

  /** The source this clip's audio came from (a URL, Blob or File), when it is known. */
  readonly src?: ClipSource;

  // What only a MIDI clip has, so that a mixed clip does not compile and
  // `clip.midiNotes != null` tells the two apart.
  readonly midiNotes?: undefined;
  readonly midiChannel?: undefined;
  readonly midiProgram?: undefined;
  readonly durationBeats?: undefined;
  readonly offsetBeats?: undefined;
}

/**
 * A MIDI clip on the timeline: it plays its notes, which are its source. Its
 * loudness is the track's volume and each note's velocity: it has no gain and
 * no fades. Make one with `createMidiClip`.
 */
export interface MidiClip extends BaseClip {
  /** The notes, in beats from where they begin (not from the clip's window). May be empty. */
  readonly midiNotes: readonly MidiNoteData[];

  /**
   * How long the clip is, in quarter notes: a MIDI clip keeps its beats when the
   * tempo changes, and `duration` is worked out from this. Missing until the
   * clip is in an arrangement, as `startBeat` can be.
   */
  readonly durationBeats?: number;

  /** Where in the notes the clip begins, in quarter notes; `offset` is worked out from it. */
  readonly offsetBeats?: number;

  /** MIDI channel (0-indexed). Channel 9 = GM percussion. */
  readonly midiChannel?: number;

  /** MIDI program number (0-127). GM instrument number for SoundFont playback. */
  readonly midiProgram?: number;

  // What only an audio clip has (see `AudioClip`).
  readonly audioBuffer?: undefined;
  readonly waveformData?: undefined;
  readonly src?: undefined;
  readonly gain?: undefined;
  readonly fadeIn?: undefined;
  readonly fadeOut?: undefined;
}

/**
 * A MIDI clip on its way into an arrangement (`createMidiClip`, a MIDI file):
 * its times may be missing. The arrangement fills them in at the song's tempo
 * when the clip enters: no start is 0, no offset is 0, and one with no length
 * ends where its last note ends (at least one quarter note long).
 */
export type NewMidiClip = Omit<MidiClip, 'start' | 'duration' | 'offset' | 'sourceDuration'> &
  Partial<Pick<MidiClip, 'start' | 'duration' | 'offset'>>;

/**
 * A clip on a track: audio or MIDI. `clip.midiNotes != null` (`isMidiClip`)
 * tells which.
 */
export type TrackClip = AudioClip | MidiClip;

/**
 * The type of a clip of the same kind as `T`: `AudioClip` or `MidiClip`, and
 * `TrackClip` when `T` can be either. What a function returns that makes new
 * clips of the kind it is given (`carveClipRange`, the engine's `splitClip`).
 */
export type ClipOfKind<T extends TrackClip> = T extends MidiClip ? MidiClip : AudioClip;

/** What a loading clip names. A string is a URL; a Blob or File is keyed by identity. */
export type ClipSource = string | Blob;

/**
 * An audio clip whose audio is not loaded yet. Times are in seconds; whatever
 * loads `src` turns it into an `AudioClip` with the same times.
 */
export interface LoadingAudioClip {
  /** Unique identifier for this clip */
  readonly id: ClipId;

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

  // What only a loading MIDI clip has.
  readonly kind?: undefined;
  readonly midiTrack?: undefined;
  readonly startBeat?: undefined;
  readonly durationBeats?: undefined;
  readonly offsetBeats?: undefined;
  readonly midiChannel?: undefined;
  readonly midiProgram?: undefined;
}

/**
 * A MIDI clip whose notes are not loaded yet: the arrangement reads them from
 * the MIDI file `src` with its `loadMidiSource` and turns it into a `MidiClip`.
 * Its times are those of a `NewMidiClip`: beats count before seconds.
 */
export interface LoadingMidiClip {
  /** What tells it from a clip that loads audio. */
  readonly kind: 'midi';

  /** Unique identifier for this clip */
  readonly id: ClipId;

  /** The MIDI file */
  readonly src: ClipSource;

  /**
   * Which track of the file, from 0, counted as `loadMidiTracks()` lists them:
   * one for each channel and program of a track, and none without notes. Left
   * out: the first, with a warning when the file has several.
   */
  readonly midiTrack?: number;

  /** Position on the timeline, in seconds. Default 0. */
  readonly start?: number;

  /** Duration in seconds. Default: up to the end of the last note, at least a quarter note. */
  readonly duration?: number;

  /** Where in the notes the clip begins, in seconds. Default 0. */
  readonly offset?: number;

  /** Position on the timeline, in quarter notes. */
  readonly startBeat?: number;

  /** Duration in quarter notes. */
  readonly durationBeats?: number;

  /** Where in the notes the clip begins, in quarter notes. */
  readonly offsetBeats?: number;

  readonly name?: string;
  readonly color?: string;

  /** MIDI channel (0-indexed). Default: that of the file's track. */
  readonly midiChannel?: number;

  /** MIDI program (0-127). Default: that of the file's track. */
  readonly midiProgram?: number;

  // What only a loading audio clip has.
  readonly gain?: undefined;
  readonly fadeIn?: undefined;
  readonly fadeOut?: undefined;
  readonly waveformData?: undefined;
}

/** A clip whose audio, or whose notes, are not loaded yet. `isLoadingMidiClip` tells which. */
export type LoadingClip = LoadingAudioClip | LoadingMidiClip;

/**
 * The fields of a track that say how it is drawn or edited, not how it plays. An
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
  'timebase',
] as const satisfies readonly (keyof ClipTrack)[];

/** A field of `TRACK_VIEW_FIELDS`. */
export type TrackViewField = (typeof TRACK_VIEW_FIELDS)[number];

/** A track as a playout adapter is given it: a `ClipTrack` without the view fields. */
export type PlayoutTrack = Omit<ClipTrack, TrackViewField>;

/** A track whose clips are loaded (`TrackClip`) or not loaded yet (`LoadingClip`). */
export type ArrangementTrack = Omit<ClipTrack, 'clips'> & {
  readonly clips: readonly (TrackClip | LoadingClip)[];
};

/**
 * A track on its way into an arrangement: its MIDI clips may be ones that have
 * no times yet (`NewMidiClip`). `getTracks()` gives an `ArrangementTrack`.
 */
export type NewTrack = Omit<ClipTrack, 'clips'> & {
  readonly clips: readonly (TrackClip | LoadingClip | NewMidiClip)[];
};

/**
 * True for a clip whose audio or notes are still to be loaded: it names a `src` and
 * has neither an `audioBuffer` nor `midiNotes`. A clip with peaks, no audio
 * and no `src` is a loaded clip without audio.
 */
export function isLoadingClip(clip: TrackClip | LoadingClip | NewMidiClip): clip is LoadingClip {
  const held = clip as Partial<TrackClip>;
  return clip.src != null && held.audioBuffer == null && held.midiNotes == null;
}

/** True for a clip whose notes are still to be loaded from a MIDI file. */
export function isLoadingMidiClip(
  clip: TrackClip | LoadingClip | NewMidiClip
): clip is LoadingMidiClip {
  return isLoadingClip(clip) && clip.kind === 'midi';
}

/** What a track holds: audio clips or MIDI clips. A track never holds both. */
export type TrackKind = 'audio' | 'midi';

/** What places a clip: its `start` in seconds, or its `startBeat`. */
export type Timebase = 'seconds' | 'beats';

/**
 * Represents a track containing multiple clips of one kind
 */
export interface ClipTrack {
  /** Unique identifier for this track */
  readonly id: TrackId;

  /**
   * What the track holds. Every clip on an audio track is an audio clip and
   * every clip on a MIDI track has `midiNotes`; the engine throws on a track
   * that breaks this. An empty track has a kind too, which decides what may be
   * recorded or added to it. A MIDI track is drawn as a piano roll.
   */
  readonly kind: TrackKind;

  /**
   * What places the clips of this track, and so what they do when the tempo
   * changes: in `'seconds'` they stay where they are, in `'beats'` they stay on
   * their beats. A change of it moves nothing by itself. Left out: beats for a
   * MIDI track, which takes no `'seconds'`, and for an audio track what the
   * engine's `audioTimebase` says (seconds by default).
   */
  readonly timebase?: Timebase;

  /** Display name for this track */
  readonly name: string;

  /** The clips on this track, all of its `kind` */
  readonly clips: readonly TrackClip[];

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
  /** Timeline position in quarter notes from 0 (optional) */
  startBeat?: number;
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
  /** The source the audio came from, when it is known */
  src?: ClipSource;
}

/**
 * Options for creating a new audio clip from a beat. `start` is worked out from
 * `startBeat`, at the tempos of `musicalTime` (an arrangement's), or at `bpm`
 * for a song of one tempo. In an arrangement the beat places the clip only on a
 * track in beats (`ClipTrack.timebase`); on one in seconds the `start` made here
 * does.
 */
export type CreateClipOptionsBeats = Omit<CreateClipOptionsSeconds, 'start' | 'startBeat'> & {
  /** Position on the timeline, in quarter notes from 0 */
  startBeat: number;
} & (
    | { musicalTime: Pick<MusicalTime, 'tempos'>; bpm?: undefined }
    | { bpm: number; musicalTime?: undefined }
  );

/**
 * Creates a new AudioClip at a beat of a song.
 *
 * @throws RangeError for a `startBeat` that is no place in a song, for tempos
 * that are no list of a song's, and as `createClipFromSeconds` does.
 * @throws TypeError without `musicalTime` and `bpm`, and for `midiNotes`.
 */
export function createClipFromBeats(options: CreateClipOptionsBeats): AudioClip {
  const { startBeat, musicalTime, bpm, ...rest } = options;
  const caller = 'createClipFromBeats';
  if (musicalTime == null && bpm == null) {
    throw new TypeError(`${caller}: give the musicalTime of the song, or a bpm`);
  }
  const problem = beatProblem(startBeat);
  if (problem !== null) throw new RangeError(`${caller}: startBeat: ${problem}`);
  const bpmProblem = musicalTime == null ? tempoProblem(bpm) : null;
  if (bpmProblem !== null) throw new RangeError(`${caller}: ${bpmProblem}`);
  const tempos = musicalTime == null ? [{ beat: 0, bpm: bpm as number }] : musicalTime.tempos;
  const temposProblem = tempos?.length === 0 ? null : tempoChangesProblem(tempos);
  if (temposProblem !== null) throw new RangeError(`${caller}: tempos: ${temposProblem}`);
  const tempo = tempoOf({ tempos });
  // Not put on the clip-time grid by itself: with a `duration` from the same
  // tempo the end could then be a unit past the start of the clip that follows.
  return buildClip({ ...rest, startBeat, start: tempo.beatToSeconds(startBeat) }, caller);
}

/**
 * Options for creating a new track
 */
export interface CreateTrackOptions {
  name: string;
  /** What the track holds. Default: 'audio'. */
  kind?: TrackKind;
  /** What places its clips. Default: see `ClipTrack.timebase`. */
  timebase?: Timebase;
  clips?: readonly TrackClip[];
  muted?: boolean;
  soloed?: boolean;
  volume?: number;
  pan?: number;
  color?: string;
  height?: number;
  spectrogramConfig?: SpectrogramConfig;
  spectrogramColorMap?: ColorMapValue;
}

/** `CreateTrackOptions` with clips of any kind an arrangement takes. */
export type CreateNewTrackOptions = Omit<CreateTrackOptions, 'clips'> &
  Partial<Pick<NewTrack, 'clips'>>;

/**
 * Creates a new AudioClip. Times are seconds and are kept as given.
 *
 * Without an `audioBuffer` (peaks first) the length of the source comes
 * from `sourceDuration`, else from `waveformData.duration`. Without a
 * `duration` the clip plays the rest of the source after `offset`.
 *
 * @throws RangeError when the start, the offset, the end (`start + duration`)
 * or the end in the source (`offset + duration`) is at or past
 * `CLIP_TIME_LIMIT_SECONDS` (2^22 s), when no `duration` is given and the
 * `offset` is at or past the end of the source (the clip would have no
 * length), and when a given `duration` runs past the end of the source
 * (`offset + duration`, more than a sample at 44100 Hz past it).
 * @throws TypeError when given `midiNotes` (plain JavaScript): `createMidiClip`
 * makes a MIDI clip.
 */
export function createClipFromSeconds(options: CreateClipOptionsSeconds): AudioClip {
  return buildClip(options, 'createClipFromSeconds');
}

/** Both factories' clip; `caller` begins each error message. */
function buildClip(options: CreateClipOptionsSeconds, caller: string): AudioClip {
  const {
    audioBuffer,
    start,
    startBeat,
    offset = 0,
    gain = 1.0,
    name,
    color,
    fadeIn,
    fadeOut,
    waveformData,
    src,
  } = options;

  // Refused, not ignored: the clip would be a silent audio clip.
  if ((options as { midiNotes?: unknown }).midiNotes != null) {
    throw new TypeError(
      `${caller}: midiNotes is not an option of an audio clip; make a MIDI clip with createMidiClip()`
    );
  }
  warnOfOldTicks(options, 'clip');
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
        ' Hz: they are drawn scaled to the clip (regeneratePeaks on the editor replaces them with peaks generated from the audio)'
    );
  }

  const duration = options.duration ?? restOfSource(offset, sourceDuration, caller);
  assertClipTimesBelowLimit({ start, offset, duration }, caller);
  if (clipRunsPastSource({ start, offset, duration }, sourceDuration)) {
    throw new RangeError(
      `${caller}: ${clipPastSourceMessage({ offset, duration }, sourceDuration)}; ` +
        'give a shorter duration, or none to play the rest of the source'
    );
  }

  return {
    id: createClipId(),
    audioBuffer,
    start,
    startBeat,
    duration,
    offset,
    sourceDuration,
    gain,
    name,
    color,
    fadeIn,
    fadeOut,
    waveformData,
    ...(src !== undefined ? { src } : {}),
  };
}

/**
 * Creates a new track with sensible defaults: a `ClipTrack`, or a `NewTrack`
 * with MIDI clips that have no times yet (`createMidiClip`), for an arrangement.
 */
export function createTrack(options: CreateTrackOptions): ClipTrack;
export function createTrack(options: CreateNewTrackOptions): NewTrack;
export function createTrack(options: CreateNewTrackOptions): NewTrack {
  const {
    name,
    kind = 'audio',
    timebase,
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
    id: createTrackId(),
    kind,
    ...(timebase !== undefined && { timebase }),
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

/** One note of a MIDI clip (`MidiClip`). */
export interface MidiNoteData {
  /** MIDI note number (0-127) */
  readonly midi: number;
  /** Note name in scientific pitch notation ("C4", "G#3") */
  readonly name: string;
  /**
   * Where it starts, in quarter notes from where the notes of its clip begin
   * (not from the clip's window). Its seconds follow the song's tempo (`timedNotes`).
   */
  readonly startBeat: number;
  /** How long it lasts, in quarter notes */
  readonly durationBeats: number;
  /** Velocity (0-1 normalized) */
  readonly velocity: number;
  /** MIDI channel (0-indexed). Channel 9 = GM percussion. Enables per-note routing in flattened tracks. */
  readonly channel?: number;
}
