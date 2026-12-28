/**
 * MIDI clips: how one is made, and which notes it takes.
 */
import { beatProblem, beatUnits } from './beatTime';
import { createClipId } from './ids';
import { warnOfOldTicks } from './oldTicks';
import { isPositiveFinite } from './positiveFinite';
import { shownValue } from './shownValue';
import { assertClipTimesBelowLimit } from './clipFactoryChecks';
import type { MidiNoteData, NewMidiClip } from './types/clip';

const isInRange = (value: number, max: number): boolean => value >= 0 && value <= max;

/** The rule of each checked field of a note; NaN and other types fail every one. */
const NOTE_RULES: readonly (readonly [keyof MidiNoteData, (note: MidiNoteData) => boolean])[] = [
  ['startBeat', ({ startBeat }) => Number.isFinite(startBeat) && startBeat >= 0],
  ['durationBeats', ({ durationBeats }) => isPositiveFinite(durationBeats)],
  ['midi', ({ midi }) => Number.isInteger(midi) && isInRange(midi, 127)],
  ['velocity', ({ velocity }) => Number.isFinite(velocity) && isInRange(velocity, 1)],
];

/** A note as it was before notes were in beats: in seconds. */
const isInSeconds = (note: MidiNoteData & { readonly time?: unknown }): boolean =>
  note != null && note.startBeat == null && note.time !== undefined;

/**
 * The notes a clip can hold, in a new array: a note with a start below 0, no
 * length, a note number that is not a whole number from 0 to 127, or a
 * velocity outside 0 to 1 is left out with a warning. Notes in seconds (`time`,
 * no `startBeat`) are left out with one warning for all of them.
 *
 * @throws TypeError for notes that are no array (plain JavaScript).
 */
export function validMidiNotes(notes: readonly MidiNoteData[]): MidiNoteData[] {
  if (!Array.isArray(notes)) {
    throw new TypeError(
      `[waveform-playlist] midiNotes must be an array of notes, got ${shownValue(notes)}`
    );
  }
  const inSeconds = notes.filter(isInSeconds).length;
  if (inSeconds > 0) {
    console.warn(
      `[waveform-playlist] ${inSeconds} MIDI note${inSeconds === 1 ? ' is' : 's are'} left out: ` +
        'a note is in quarter notes now. Give startBeat and durationBeats in place of time and ' +
        'duration (beats = seconds * bpm / 60 at one tempo)'
    );
  }
  return notes.filter((note, index) => {
    if (isInSeconds(note)) return false;
    if (note == null) {
      console.warn(`[waveform-playlist] MIDI note ${index} is left out: it is ${note}`);
      return false;
    }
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
 * Options for creating a MIDI clip. Each time can be given in seconds or in
 * beats. The arrangement works the other one out, at the song's tempo, and
 * the beats count when both are given.
 */
export interface CreateMidiClipOptions {
  /** The notes, in beats from where they begin. May be empty. */
  midiNotes: readonly MidiNoteData[];
  /** Position on the timeline, in seconds. Default 0. */
  start?: number;
  /** Position on the timeline, in quarter notes from 0. */
  startBeat?: number;
  /** Default: to the end of the last note, at least one quarter note. */
  duration?: number;
  /** The length in quarter notes. */
  durationBeats?: number;
  /** Where in the notes the clip starts playing, in seconds. Default 0. */
  offset?: number;
  /** Where in the notes the clip starts playing, in quarter notes. */
  offsetBeats?: number;
  /** MIDI channel (0-indexed). Channel 9 = GM percussion. */
  midiChannel?: number;
  /** MIDI program number (0-127). GM instrument for SoundFont playback. */
  midiProgram?: number;
  name?: string;
  color?: string;
}

const CALLER = 'createMidiClip';

/**
 * Throws a `RangeError` for a field in beats that is given and is no place in a
 * song, and for a length of nothing. `caller` begins the message.
 */
export function assertMidiClipBeats(
  clip: Pick<NewMidiClip, 'startBeat' | 'offsetBeats' | 'durationBeats'>,
  caller: string
): void {
  for (const field of ['startBeat', 'offsetBeats', 'durationBeats'] as const) {
    const value = clip[field];
    if (value == null) continue;
    const problem = beatProblem(value);
    if (problem !== null) throw new RangeError(`${caller}: ${field}: ${problem}`);
    if (field === 'durationBeats' && beatUnits(value) === 0) {
      throw new RangeError(`${caller}: durationBeats must be more than 0, got ${value}`);
    }
  }
}

/**
 * Throws with no `midiNotes`, and for an `audioBuffer` or a `sourceDuration`:
 * only plain JavaScript can do either. Any other field of an audio clip is
 * ignored.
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
}

/**
 * Creates a MIDI clip for an arrangement, which fills in the times that are
 * not given (`NewMidiClip`): nothing here knows the tempo of the song. Notes
 * that cannot be played are left out with a warning (`validMidiNotes`).
 *
 * @throws RangeError when a time is at or past `CLIP_TIME_LIMIT_SECONDS`
 * (2^22 s), and for beats that are no place in a song (more than 0 for the length).
 * @throws TypeError with no array of `midiNotes`, and for an `audioBuffer` or a
 * `sourceDuration` (plain JavaScript).
 */
export function createMidiClip(options: CreateMidiClipOptions): NewMidiClip {
  assertMidiOptions(options);
  assertMidiClipBeats(options, CALLER);
  warnOfOldTicks(options, 'clip');
  const { midiChannel, midiProgram, name, color } = options;
  // null, from plain JavaScript, is not given.
  const start = options.start ?? undefined;
  const duration = options.duration ?? undefined;
  const offset = options.offset ?? undefined;
  assertClipTimesBelowLimit(
    { start: start ?? 0, offset: offset ?? 0, duration: duration ?? 0 },
    CALLER
  );
  return {
    id: createClipId(),
    start,
    startBeat: options.startBeat ?? undefined,
    duration,
    durationBeats: options.durationBeats ?? undefined,
    offset,
    offsetBeats: options.offsetBeats ?? undefined,
    name,
    color,
    midiNotes: validMidiNotes(options.midiNotes),
    midiChannel,
    midiProgram,
  };
}
