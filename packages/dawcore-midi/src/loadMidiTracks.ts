import {
  type ClipTrack,
  type MidiNoteData,
  assertTimeLimit,
  createClipFromSeconds,
  refuseSignalAsOptions,
  createTrack,
  shownValue,
} from '@waveform-playlist/core';
import { parseMidiFile, parseMidiUrl, type ParsedMidi } from './parseMidiFile';

/** What a MIDI track needs besides its notes. */
export interface MidiTrackShape {
  /** Clip position on the timeline, in seconds (default 0). */
  start?: number;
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
  notes: readonly MidiNoteData[],
  name: string,
  noteDuration: number,
  midiChannel?: number,
  midiProgram?: number
): ClipTrack {
  const clipDuration = shape.duration ?? noteDuration;
  const clip = createClipFromSeconds({
    start: shape.start ?? 0,
    duration: clipDuration,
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
  /**
   * For a URL: how long the fetch may go without receiving data, in
   * milliseconds (no response yet, or no new bytes). Default 30000;
   * `Infinity` for no limit. A fetch that stalls rejects with an `Error`
   * named `'TimeoutError'`. Reading a `File` or `Blob` is not timed.
   */
  stallTimeout?: number;
}

const PREFIX = '[waveform-playlist] loadMidiTracks: ';

/** A number, or a `TypeError` in the style of the arrangement's number checks. */
function assertFinite(value: unknown, name: string, requirement: string): asserts value is number {
  // Number.isFinite does not convert: a numeric string is not a number.
  if (!Number.isFinite(value)) {
    throw new TypeError(`${PREFIX}${name} must be ${requirement}, got ${shownValue(value)}`);
  }
}

function assertPositive(value: unknown, name: string): void {
  assertFinite(value, name, 'a positive finite number');
  if (value <= 0) throw new RangeError(`${PREFIX}${name} must be > 0, got ${shownValue(value)}`);
}

/**
 * The numbers a clip is placed with, checked before anything is fetched or
 * read: a `TypeError` for a value that is not a finite number, a
 * `RangeError` for one out of range. `start` and `duration` that are
 * `undefined` or `null` were not given.
 */
function assertPlacement(options: LoadMidiTracksOptions): void {
  const { start, duration } = options;
  if (start != null) {
    assertFinite(start, 'start', 'a finite number >= 0');
    if (start < 0) throw new RangeError(`${PREFIX}start must be >= 0, got ${shownValue(start)}`);
  }
  if (duration != null) assertPositive(duration, 'duration');
  // Checked for every source, a File or Blob included, as the fetch would.
  if (options.stallTimeout != null) assertTimeLimit(options.stallTimeout, 'stallTimeout');
}

/**
 * The parsed file. An abort while a Blob is being read is checked before its
 * bytes are parsed, so it rejects with the signal's reason also for bytes
 * that are not MIDI, and nothing is parsed for a load nobody waits for.
 */
async function parseSource(
  src: string | File | Blob,
  flatten: boolean | undefined,
  signal: AbortSignal | undefined,
  stallTimeout: number | undefined
): Promise<ParsedMidi> {
  if (typeof src === 'string') return parseMidiUrl(src, { flatten, signal, stallTimeout });
  const bytes = await src.arrayBuffer();
  signal?.throwIfAborted();
  return parseMidiFile(bytes, { flatten });
}

/**
 * Load a MIDI file (a URL, a `File` or a `Blob`) as `kind: 'midi'` tracks,
 * one per MIDI track of the file (one in all with `flatten`). Each clip holds
 * the notes in `midiNotes`, positioned at `start` seconds and as long as
 * `duration` seconds (default: the track's last note). A clip's times are
 * seconds, so no sample rate is needed and the tracks play on any device.
 * Each call makes new track and clip ids, so two calls on one file never
 * share an id.
 *
 * A `start` that is not a finite number of 0 or more and a `duration` that
 * is not a positive finite number reject the promise before anything is fetched or read, with
 * a `TypeError` (not a finite number, a numeric string included) or a
 * `RangeError` (out of range). A `start` or `duration` of `undefined` or
 * `null` was not given.
 *
 * If `signal` aborts, the promise rejects with the signal's reason (an
 * `AbortError` for `controller.abort()`) and no tracks are returned, wherever
 * in the load the abort lands. A URL whose fetch receives no data for
 * `stallTimeout` milliseconds (30 seconds by default) rejects with an `Error`
 * named `'TimeoutError'`.
 *
 * @example
 * const tracks = await loadMidiTracks('/song.mid');
 */
export async function loadMidiTracks(
  src: string | File | Blob,
  options: LoadMidiTracksOptions = {}
): Promise<ClipTrack[]> {
  refuseSignalAsOptions(options, 'loadMidiTracks', 'loadMidiTracks(src, { signal })');
  // `null` from plain JavaScript is options not given, as `undefined` is.
  const given = options ?? {};
  assertPlacement(given);
  // A null `start` or `duration` was not given: `createMidiTrack` reads both with `??`.
  const { flatten, start, duration, name, signal, stallTimeout } = given;
  signal?.throwIfAborted();
  const parsed = await parseSource(src, flatten, signal, stallTimeout);
  // A fetch that resolved although the signal aborted meanwhile.
  signal?.throwIfAborted();
  const tracks = buildMidiTracks(parsed, { start, duration });
  if (name === undefined || tracks.length !== 1) return tracks;
  const [only] = tracks;
  return [{ ...only, name, clips: only.clips.map((clip) => ({ ...clip, name })) }];
}
