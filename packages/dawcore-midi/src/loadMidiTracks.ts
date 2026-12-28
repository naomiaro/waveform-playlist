import {
  type MusicalTime,
  type NewTrack,
  assertTimeLimit,
  createMidiClip,
  refuseSignalAsOptions,
  createTrack,
  shownValue,
} from '@waveform-playlist/core';
import { startingAt } from './fileTime';
import { parseMidiFile, parseMidiUrl, type ParsedMidi } from './parseMidiFile';

/** What `loadMidiTracks` gives: `addMidiTracks(arrangement, loaded)` adds it to a song. */
export interface LoadedMidi {
  /** One track per MIDI track that has notes, in file order. */
  readonly tracks: readonly NewTrack[];
  /**
   * The tempos and time signatures of the file, for a song that has none of its
   * own. With a `start` they are moved along with the clips: the first tempo also
   * covers the time before them.
   */
  readonly musicalTime: MusicalTime;
  /** Where the last note of the file ends, in quarter notes from its beginning. */
  readonly durationBeats: number;
  /** The name in the file's header, or an empty string. */
  readonly name: string;
}

/** One track per parsed MIDI track, each with one clip. Every call makes new track and clip ids. */
function buildMidiTracks(
  parsed: ParsedMidi,
  start: number,
  duration: number | undefined
): NewTrack[] {
  return parsed.tracks.map(({ name, notes, channel, programNumber }) =>
    createTrack({
      name,
      kind: 'midi',
      clips: [
        createMidiClip({
          start,
          duration,
          midiNotes: notes,
          midiChannel: channel,
          midiProgram: programNumber,
          name,
        }),
      ],
    })
  );
}

export interface LoadMidiTracksOptions {
  /** Merge all MIDI tracks of the file into one track (default false). */
  flatten?: boolean;
  /**
   * Where the clips start on the timeline, in seconds: 0 or more (default 0). They
   * start on the nearest tick of the file, which is within half a tick of the file.
   */
  start?: number;
  /** Clip duration in seconds, above 0 (default: to the end of the track's last note, at the song's tempo). */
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
  let bytes: ArrayBuffer;
  try {
    bytes = await src.arrayBuffer();
  } catch (error) {
    signal?.throwIfAborted();
    const file = 'name' in src ? `the file "${src.name}"` : 'the Blob';
    throw new Error(`${PREFIX}${file} (${src.size} bytes) could not be read: ${String(error)}`);
  }
  signal?.throwIfAborted();
  return parseMidiFile(bytes, { flatten });
}

/**
 * Load a MIDI file (a URL, a `File` or a `Blob`) as `kind: 'midi'` tracks,
 * one per MIDI track of the file (one in all with `flatten`), with its tempos and
 * time signatures. Each clip holds its notes in `midiNotes`, in quarter notes, so
 * how long they sound follows from the tempos of the song they are added to.
 * `addMidiTracks` adds them, and gives a song with no tracks the tempos and time signatures of the file that it has not set.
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
 * addMidiTracks(arrangement, await loadMidiTracks('/song.mid'));
 */
export async function loadMidiTracks(
  src: string | File | Blob,
  options: LoadMidiTracksOptions = {}
): Promise<LoadedMidi> {
  refuseSignalAsOptions(options, 'loadMidiTracks', 'loadMidiTracks(src, { signal })');
  // `null` from plain JavaScript is options not given, as `undefined` is.
  const given = options ?? {};
  assertPlacement(given);
  const { flatten, start, duration, name, signal, stallTimeout } = given;
  signal?.throwIfAborted();
  const parsed = await parseSource(src, flatten, signal, stallTimeout);
  // A fetch that resolved although the signal aborted meanwhile.
  signal?.throwIfAborted();
  // A null `start` or `duration` was not given.
  const placed = startingAt(parsed.musicalTime, start ?? 0);
  const built = buildMidiTracks(parsed, placed.start, duration ?? undefined);
  const tracks = name !== undefined && built.length === 1 ? [renamed(built[0], name)] : built;
  return {
    tracks,
    musicalTime: placed.musicalTime,
    durationBeats: parsed.durationBeats,
    name: parsed.name,
  };
}

const renamed = (track: NewTrack, name: string): NewTrack => ({
  ...track,
  name,
  clips: track.clips.map((clip) => ({ ...clip, name })),
});
