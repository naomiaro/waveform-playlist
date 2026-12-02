import {
  type ClipTrack,
  type MidiNoteData,
  createClipFromSeconds,
  createTrack,
} from '@waveform-playlist/core';
import { parseMidiFile, parseMidiUrl, type ParsedMidi } from './parseMidiFile';

/** What a MIDI track needs besides its notes. */
export interface MidiTrackShape {
  /** Sample rate for sample-based timeline positioning. */
  sampleRate: number;
  /** Clip position on the timeline, in seconds (default 0). */
  startTime?: number;
  /** Clip duration in seconds; default is the track's own duration. */
  duration?: number;
}

/**
 * The one place a MIDI track is built: one clip holding `notes`, on a
 * `kind: 'midi'` track. Every call makes new track and clip ids.
 * Not exported from the package.
 */
export function createMidiTrack(
  shape: MidiTrackShape,
  notes: MidiNoteData[],
  name: string,
  noteDuration: number,
  midiChannel?: number,
  midiProgram?: number
): ClipTrack {
  const clipDuration = shape.duration ?? noteDuration;
  const clip = createClipFromSeconds({
    startTime: shape.startTime ?? 0,
    duration: clipDuration,
    sampleRate: shape.sampleRate,
    sourceDuration: clipDuration,
    midiNotes: notes,
    midiChannel,
    midiProgram,
    name,
  });
  return createTrack({
    name,
    kind: 'midi',
    clips: [clip],
  });
}

/** One track per parsed MIDI track, in file order. Does not change `parsed`. */
export function buildMidiTracks(parsed: ParsedMidi, shape: MidiTrackShape): ClipTrack[] {
  return parsed.tracks.map((track) =>
    createMidiTrack(
      shape,
      track.notes,
      track.name,
      track.duration,
      track.channel,
      track.programNumber
    )
  );
}

export interface LoadMidiTracksOptions {
  /**
   * Sample rate of the timeline, usually `AudioContext.sampleRate`. Required:
   * clip positions are integer samples and MIDI has no rate of its own, so no
   * default would be right on every device.
   */
  sampleRate: number;
  /** Merge all MIDI tracks of the file into one track (default false). */
  flatten?: boolean;
  /** Where the clips start on the timeline, in seconds: 0 or more (default 0). */
  start?: number;
  /** Clip duration in seconds, above 0 (default: the end of the track's last note). */
  duration?: number;
  /**
   * Names the track and its clip when the file yields exactly one (a
   * single-track file, or `flatten`). Several tracks keep their own MIDI names.
   */
  name?: string;
  /** Aborts the fetch and the load; the promise rejects with the signal's reason. */
  signal?: AbortSignal;
}

const PREFIX = '[waveform-playlist] loadMidiTracks: ';

/** A number, or a `TypeError` in the style of the arrangement's number checks. */
function assertFinite(value: unknown, name: string, requirement: string): asserts value is number {
  // Number.isFinite does not convert: a numeric string is not a number.
  if (!Number.isFinite(value)) {
    throw new TypeError(`${PREFIX}${name} must be ${requirement}, got ${String(value)}`);
  }
}

function assertPositive(value: unknown, name: string): void {
  assertFinite(value, name, 'a positive finite number');
  if (value <= 0) throw new RangeError(`${PREFIX}${name} must be > 0, got ${String(value)}`);
}

/**
 * The numbers a clip is placed with, checked before anything is fetched or
 * read: a `TypeError` for a value that is not a finite number, a
 * `RangeError` for one out of range. `start` and `duration` that are
 * `undefined` or `null` were not given; `sampleRate` is required.
 */
function assertPlacement(options: LoadMidiTracksOptions): void {
  const { sampleRate, start, duration } = options;
  assertPositive(sampleRate, 'sampleRate');
  if (start != null) {
    assertFinite(start, 'start', 'a finite number >= 0');
    if (start < 0) throw new RangeError(`${PREFIX}start must be >= 0, got ${String(start)}`);
  }
  if (duration != null) assertPositive(duration, 'duration');
}

/**
 * The parsed file. An abort while a Blob is being read is checked before its
 * bytes are parsed, so it rejects with the signal's reason also for bytes
 * that are not MIDI, and nothing is parsed for a load nobody waits for.
 */
async function parseSource(
  src: string | File | Blob,
  flatten: boolean | undefined,
  signal: AbortSignal | undefined
): Promise<ParsedMidi> {
  if (typeof src === 'string') return parseMidiUrl(src, { flatten }, signal);
  const bytes = await src.arrayBuffer();
  signal?.throwIfAborted();
  return parseMidiFile(bytes, { flatten });
}

/**
 * Load a MIDI file (a URL, a `File` or a `Blob`) as `kind: 'midi'` tracks,
 * one per MIDI track of the file (one in all with `flatten`). Each clip holds
 * the notes in `midiNotes`, positioned at `start` seconds and as long as
 * `duration` seconds (default: the track's last note), both converted to
 * samples at `sampleRate`. Each call makes new track and clip ids, so two calls
 * on one file never share an id.
 *
 * A `sampleRate` that is not a positive finite number, a `start` that is
 * not a finite number of 0 or more and a `duration` that is not a positive
 * finite number reject the promise before anything is fetched or read, with
 * a `TypeError` (not a finite number, a numeric string included) or a
 * `RangeError` (out of range). A `start` or `duration` of `undefined` or
 * `null` was not given.
 *
 * If `signal` aborts, the promise rejects with the signal's reason (an
 * `AbortError` for `controller.abort()`) and no tracks are returned, wherever
 * in the load the abort lands.
 *
 * @example
 * const tracks = await loadMidiTracks('/song.mid', { sampleRate: ctx.sampleRate });
 */
export async function loadMidiTracks(
  src: string | File | Blob,
  options: LoadMidiTracksOptions
): Promise<ClipTrack[]> {
  assertPlacement(options);
  const { sampleRate, flatten, name, signal } = options;
  // null is a value that was not given.
  const start = options.start ?? undefined;
  const duration = options.duration ?? undefined;
  signal?.throwIfAborted();
  const parsed = await parseSource(src, flatten, signal);
  // A fetch that resolved although the signal aborted meanwhile.
  signal?.throwIfAborted();
  const tracks = buildMidiTracks(parsed, { sampleRate, startTime: start, duration });
  if (name === undefined || tracks.length !== 1) return tracks;
  const [only] = tracks;
  return [{ ...only, name, clips: only.clips.map((clip) => ({ ...clip, name })) }];
}
