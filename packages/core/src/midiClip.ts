/**
 * MIDI clips: how one is made, which notes it takes and how long its source is.
 */
import { clipSourceEndUnits, clipTimeSeconds } from './clipTime';
import { createClipId } from './ids';
import { isPositiveFinite } from './positiveFinite';
import { shownValue } from './shownValue';
import { assertClipTimesBelowLimit, restOfSource } from './clipFactoryChecks';
import type { MidiClip, MidiNoteData } from './types/clip';

/** The least length of a MIDI clip's source: one with no notes yet still has a place for them. */
const MIN_MIDI_SOURCE_SECONDS = 1;

const isInRange = (value: number, max: number): boolean => value >= 0 && value <= max;

/** The rule of each checked field of a note; NaN and other types fail every one. */
const NOTE_RULES: readonly (readonly [keyof MidiNoteData, (note: MidiNoteData) => boolean])[] = [
  ['time', ({ time }) => Number.isFinite(time) && time >= 0],
  ['duration', ({ duration }) => isPositiveFinite(duration)],
  ['midi', ({ midi }) => Number.isInteger(midi) && isInRange(midi, 127)],
  ['velocity', ({ velocity }) => Number.isFinite(velocity) && isInRange(velocity, 1)],
];

/**
 * The notes a clip can hold, in a new array: a note with a time below 0, no
 * length, a note number that is not a whole number from 0 to 127, or a
 * velocity outside 0 to 1 is left out with a warning.
 */
export function validMidiNotes(notes: readonly MidiNoteData[]): MidiNoteData[] {
  return notes.filter((note, index) => {
    const broken = NOTE_RULES.find(([, holds]) => !holds(note));
    if (!broken) return true;
    const [field] = broken;
    console.warn(
      `[waveform-playlist] MIDI note ${index} is left out: its ${field} is ${shownValue(note[field])}`
    );
    return false;
  });
}

/**
 * The length of a MIDI clip's source, in seconds. It spans the notes and at
 * least 1 s, and it covers the clip's window up to its end in the source,
 * counted from the parts as the edits count it (`clipSourceEndUnits`), so a
 * clip may run past its last note. `window` is null for a clip with no
 * duration yet. The one rule for a clip that is made and one that changes.
 */
export function midiSourceSeconds(
  notes: readonly MidiNoteData[],
  window: { start: number; offset: number; duration: number } | null
): number {
  const notesEnd = notes.reduce((max, note) => Math.max(max, note.time + note.duration), 0);
  const windowEnd = window ? clipTimeSeconds(clipSourceEndUnits(window)) : 0;
  return Math.max(notesEnd, windowEnd, MIN_MIDI_SOURCE_SECONDS);
}

interface MidiClipFields {
  /** The notes, timed from the start of the source. May be empty. */
  midiNotes: readonly MidiNoteData[];
  /** Default: the rest of the notes after `offset` (at least 1 s from the start of the source). */
  duration?: number;
  /** Where in the notes the clip starts playing. Default 0. */
  offset?: number;
  /** MIDI channel (0-indexed). Channel 9 = GM percussion. */
  midiChannel?: number;
  /** MIDI program number (0-127). GM instrument for SoundFont playback. */
  midiProgram?: number;
  name?: string;
  color?: string;
}

/** Where the clip is: in seconds, or in ticks together with their place in seconds. */
type MidiClipPlace =
  | {
      /** Position on the timeline. Default 0. */
      start?: number;
      startTick?: undefined;
    }
  | {
      /** The place of `startTick` in seconds, at the song's tempo. */
      start: number;
      /** Timeline position in ticks. */
      startTick: number;
    };

/** Options for creating a MIDI clip. Times are in seconds. */
export type CreateMidiClipOptions = MidiClipFields & MidiClipPlace;

const CALLER = 'createMidiClip';

/**
 * Throws with no `midiNotes`, and for an `audioBuffer` or a `sourceDuration`:
 * only plain JavaScript can do either. Any other field of an audio clip is
 * ignored. Throws too for a `startTick` with no `start`: nothing here knows the
 * tempo, and a start of 0 would disagree with the tick.
 */
function assertMidiOptions(options: CreateMidiClipOptions): void {
  const given = options as CreateMidiClipOptions & {
    audioBuffer?: unknown;
    sourceDuration?: unknown;
  };
  if (given.midiNotes == null) {
    throw new TypeError(`${CALLER}: midiNotes is required; give [] for a clip with no notes yet`);
  }
  if (given.audioBuffer != null) {
    throw new TypeError(`${CALLER}: a MIDI clip takes no audioBuffer; its notes are its source`);
  }
  if (given.sourceDuration != null) {
    throw new TypeError(
      `${CALLER}: sourceDuration is not an option, it follows from the notes; ` +
        'give duration for the length of the clip'
    );
  }
  if (given.startTick != null && given.start == null) {
    throw new TypeError(
      `${CALLER}: startTick needs start, its place in seconds at the tempo of the song`
    );
  }
}

/**
 * Creates a MIDI clip. Notes that cannot be played are left out with a
 * warning (`validMidiNotes`), and the length of the source follows from the
 * notes and the clip's window (`midiSourceSeconds`).
 *
 * @throws RangeError when a time is at or past `CLIP_TIME_LIMIT_SECONDS`
 * (2^22 s), or when no `duration` is given and the `offset` is at or past the
 * end of the notes.
 * @throws TypeError with no `midiNotes`, or when given an `audioBuffer` or a
 * `sourceDuration` or a `startTick` without a `start` (plain JavaScript).
 */
export function createMidiClip(options: CreateMidiClipOptions): MidiClip {
  assertMidiOptions(options);
  const { midiChannel, midiProgram, name, color } = options;
  // null, from plain JavaScript, is not given.
  const start = options.start ?? 0;
  const startTick = options.startTick ?? undefined;
  const offset = options.offset ?? 0;
  const midiNotes = validMidiNotes(options.midiNotes);
  const window = options.duration != null ? { start, offset, duration: options.duration } : null;
  const sourceDuration = midiSourceSeconds(midiNotes, window);
  const duration = window?.duration ?? restOfSource(offset, sourceDuration, CALLER);
  assertClipTimesBelowLimit({ start, offset, duration }, CALLER);
  return {
    id: createClipId(),
    start,
    startTick,
    duration,
    offset,
    sourceDuration,
    name,
    color,
    midiNotes,
    midiChannel,
    midiProgram,
  };
}
