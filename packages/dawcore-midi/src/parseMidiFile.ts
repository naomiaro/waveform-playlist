import { Midi } from '@tonejs/midi';
import {
  fetchArrayBuffer,
  refuseSignalAsOptions,
  type FetchArrayBufferOptions,
  type MidiNoteData,
  type MusicalTime,
} from '@waveform-playlist/core';
import { musicalTimeOf } from './fileTime';

export interface ParsedMidiTrack {
  /** Track name from the MIDI file */
  name: string;
  /** Parsed notes in MidiNoteData format */
  notes: MidiNoteData[];
  /** Where its last note ends, in quarter notes */
  durationBeats: number;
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
  /** Where the last note of the file ends, in quarter notes (0 with no notes) */
  durationBeats: number;
  /** Song name from MIDI header (empty string when not set) */
  name: string;
  /**
   * Every tempo and time signature of the file, in its own ticks (`ppqn` says how
   * many make a quarter note), as `arrangement.setMusicalTime()` takes them. A list
   * is empty when the file has none, which plays at 120 bpm or in 4/4. Time
   * signatures a song cannot count in (one off the bar line of the one before) are
   * left out, all of them, with a warning.
   */
  musicalTime: MusicalTime & { readonly ppqn: number };
}

export interface ParseMidiOptions {
  /**
   * When true, merges all note-bearing MIDI tracks into a single
   * ParsedMidiTrack (notes in the order they start, per-note `channel` preserved for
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

function mapNotes(track: Midi['tracks'][number], ppqn: number): MidiNoteData[] {
  return track.notes.map((note) => ({
    midi: note.midi,
    name: note.name,
    startBeat: note.ticks / ppqn,
    durationBeats: note.durationTicks / ppqn,
    velocity: note.velocity,
    channel: track.channel,
  }));
}

/**
 * Where the last note ends, in quarter notes. Exported for direct unit
 * testing (large-array regression); NOT part of the public API — do not
 * re-export from index.ts.
 */
export function getEndBeat(notes: readonly MidiNoteData[]): number {
  // No spread into Math.max — dense files (black MIDI, long captures) have
  // enough notes to overflow the argument stack (RangeError at ~130k args).
  let max = 0;
  for (const n of notes) {
    const end = n.startBeat + n.durationBeats;
    if (end > max) max = end;
  }
  return max;
}

/**
 * Parse a MIDI file from an ArrayBuffer.
 *
 * Returns its tracks, whose notes are in quarter notes, and its tempos and time
 * signatures. How long a note sounds follows from the tempos of the song it is in.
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

  const musicalTime = musicalTimeOf(midi);

  // Parse all tracks that have notes
  const parsedTracks: ParsedMidiTrack[] = midi.tracks
    .filter((track) => track.notes.length > 0)
    .map((track) => {
      const notes = mapNotes(track, musicalTime.ppqn);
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
        durationBeats: getEndBeat(notes),
        channel: track.channel,
        instrument,
        programNumber,
      };
    });

  if (options.flatten && parsedTracks.length > 0) {
    const allNotes = parsedTracks.flatMap((t) => t.notes);
    allNotes.sort((a, b) => a.startBeat - b.startBeat);
    const durationBeats = getEndBeat(allNotes);

    return {
      tracks: [
        {
          name: midi.name || 'MIDI',
          notes: allNotes,
          durationBeats,
          channel: parsedTracks[0].channel,
          instrument: parsedTracks[0].instrument,
          programNumber: parsedTracks[0].programNumber,
        },
      ],
      durationBeats,
      name: midi.name || '',
      musicalTime,
    };
  }

  const durationBeats = parsedTracks.reduce((max, t) => Math.max(max, t.durationBeats), 0);

  return {
    tracks: parsedTracks,
    durationBeats,
    name: midi.name || '',
    musicalTime,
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
  refuseSignalAsOptions(options, 'parseMidiUrl', 'parseMidiUrl(url, { signal })');
  const { signal, stallTimeout, ...parseOptions } = options ?? {};
  const buffer = await fetchArrayBuffer(url, { signal, stallTimeout });
  return parseMidiFile(buffer, parseOptions);
}
