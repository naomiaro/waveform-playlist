import { Midi } from '@tonejs/midi';
import {
  fetchArrayBuffer,
  isAbortSignal,
  type FetchArrayBufferOptions,
  type MidiNoteData,
} from '@waveform-playlist/core';

export interface ParsedMidiTrack {
  /** Track name from the MIDI file */
  name: string;
  /** Parsed notes in MidiNoteData format */
  notes: MidiNoteData[];
  /** Duration in seconds (end of last note) */
  duration: number;
  /** MIDI channel (9/10 = percussion) */
  channel: number;
  /** Instrument name from MIDI program change */
  instrument: string;
  /** GM program number (0-127) from MIDI program change event */
  programNumber: number;
}

export interface ParsedMidi {
  /** Individual MIDI tracks with their notes */
  tracks: ParsedMidiTrack[];
  /** Total duration in seconds (max of all track durations; 0 if no note-bearing tracks) */
  duration: number;
  /** Song name from MIDI header (empty string when not set) */
  name: string;
  /**
   * First tempo in BPM (default 120 if none specified).
   *
   * Note: multi-tempo files (e.g., ritardando, tempo automation) have N tempo
   * events but this field reports only the first. Note timings inside
   * `tracks[].notes` are already tempo-adjusted by `@tonejs/midi`, so playback
   * stays correct — but if you set `editor.bpm = parsed.bpm` on a multi-tempo
   * file the visual grid will not match the audio mid-piece.
   */
  bpm: number;
  /** Time signature as [numerator, denominator] (default [4, 4]) */
  timeSignature: [number, number];
}

export interface ParseMidiOptions {
  /**
   * When true, merges all note-bearing MIDI tracks into a single
   * ParsedMidiTrack (notes sorted by time, per-note `channel` preserved for
   * downstream routing). The result has at most one track — and ZERO tracks
   * when the file has no note-bearing tracks, so don't index `tracks[0]`
   * unconditionally. The merged track's track-level `channel`, `instrument`,
   * and `programNumber` are taken from the first parsed track and are
   * labeling metadata only — rely on each note's own `channel` for playback.
   */
  flatten?: boolean;
}

/**
 * Title-case an instrument name from @tonejs/midi.
 * "acoustic grand piano" → "Acoustic Grand Piano"
 * "electric bass (finger)" → "Electric Bass (Finger)"
 */
function titleCase(str: string): string {
  return str.replace(/\b\w/g, (c) => c.toUpperCase());
}

function mapNotes(track: Midi['tracks'][number]): MidiNoteData[] {
  return track.notes.map((note) => ({
    midi: note.midi,
    name: note.name,
    time: note.time,
    duration: note.duration,
    velocity: note.velocity,
    channel: track.channel,
  }));
}

/**
 * End time (seconds) of the last-ending note. Exported for direct unit
 * testing (large-array regression); NOT part of the public API — do not
 * re-export from index.ts.
 */
export function getTrackDuration(notes: MidiNoteData[]): number {
  // No spread into Math.max — dense files (black MIDI, long captures) have
  // enough notes to overflow the argument stack (RangeError at ~130k args).
  let max = 0;
  for (const n of notes) {
    const end = n.time + n.duration;
    if (end > max) max = end;
  }
  return max;
}

/**
 * Parse a MIDI file from an ArrayBuffer.
 *
 * Returns structured data with tracks, notes, tempo, and time signature.
 * Notes are already in seconds (tempo-adjusted by @tonejs/midi).
 */
export function parseMidiFile(data: ArrayBuffer, options: ParseMidiOptions = {}): ParsedMidi {
  // @tonejs/midi throws raw internal errors ("Bad MIDI file. Expected
  // 'MHdr'...") on invalid input; wrap so callers can tell WHICH boundary
  // rejected the data. String concat, not Error.cause — target is ES2020.
  let midi: Midi;
  try {
    midi = new Midi(data);
  } catch (err) {
    throw new Error(
      'parseMidiFile: invalid or corrupt MIDI data (' + data.byteLength + ' bytes): ' + String(err)
    );
  }

  const bpm = midi.header.tempos.length > 0 ? midi.header.tempos[0].bpm : 120;

  const timeSig =
    midi.header.timeSignatures.length > 0 ? midi.header.timeSignatures[0].timeSignature : [4, 4];

  // Parse all tracks that have notes
  const parsedTracks: ParsedMidiTrack[] = midi.tracks
    .filter((track) => track.notes.length > 0)
    .map((track) => {
      const notes = mapNotes(track);
      const instrument = track.instrument.name;
      const programNumber = track.instrument.number;
      // Channel 9 = GM percussion. Use "Drums" for clarity.
      // For melodic tracks: prefer GM instrument name when program is non-default (> 0),
      // since @tonejs/midi defaults to "acoustic grand piano" even with no program change.
      // Fall back to track name, then channel number.
      let name: string;
      if (track.channel === 9) {
        name = 'Drums';
      } else if (programNumber > 0) {
        name = titleCase(instrument);
      } else {
        name = track.name.trim() || titleCase(instrument) || `Channel ${track.channel + 1}`;
      }
      return {
        name,
        notes,
        duration: getTrackDuration(notes),
        channel: track.channel,
        instrument,
        programNumber,
      };
    });

  if (options.flatten && parsedTracks.length > 0) {
    const allNotes = parsedTracks.flatMap((t) => t.notes);
    allNotes.sort((a, b) => a.time - b.time);
    const duration = getTrackDuration(allNotes);

    return {
      tracks: [
        {
          name: midi.name || 'MIDI',
          notes: allNotes,
          duration,
          channel: parsedTracks[0].channel,
          instrument: parsedTracks[0].instrument,
          programNumber: parsedTracks[0].programNumber,
        },
      ],
      duration,
      name: midi.name || '',
      bpm,
      timeSignature: timeSig as [number, number],
    };
  }

  const duration = parsedTracks.reduce((max, t) => (t.duration > max ? t.duration : max), 0);

  return {
    tracks: parsedTracks,
    duration,
    name: midi.name || '',
    bpm,
    timeSignature: timeSig as [number, number],
  };
}

/** Options of `parseMidiUrl`: the parse options, and the fetch's `signal` and `stallTimeout`. */
export interface ParseMidiUrlOptions extends ParseMidiOptions, FetchArrayBufferOptions {}

/**
 * Fetch and parse a MIDI file from a URL, through core's `fetchArrayBuffer`.
 *
 * `signal` aborts the fetch (the call rejects with its `reason`, e.g. on a
 * component's unmount). `stallTimeout` is how long the fetch may go without
 * receiving data, in milliseconds (default 30000; `Infinity` for no limit):
 * a fetch that stalls rejects with an `Error` named `'TimeoutError'`. A
 * response that is not ok rejects with `Failed to fetch <url>: <status>`;
 * messages name the URL without its query string, fragment or credentials.
 *
 * The signal goes in the options: a signal passed in the options' place,
 * `parseMidiUrl(url, signal)`, rejects with a `TypeError`. A third argument
 * is ignored (the old `parseMidiUrl(url, options, signal)`, which
 * `@dawcore/components` 0.0.39 still makes: its MIDI URLs load, without the
 * abort). `null` options are options not given.
 */
export async function parseMidiUrl(
  url: string,
  options: ParseMidiUrlOptions = {}
): Promise<ParsedMidi> {
  // A signal where the options go would otherwise be read as empty options.
  if (isAbortSignal(options)) {
    throw new TypeError(
      '[waveform-playlist] parseMidiUrl takes the signal in its options: ' +
        'parseMidiUrl(url, { signal }), not parseMidiUrl(url, signal)'
    );
  }
  const { signal, stallTimeout, ...parseOptions } = options ?? {};
  const buffer = await fetchArrayBuffer(url, { signal, stallTimeout });
  return parseMidiFile(buffer, parseOptions);
}
