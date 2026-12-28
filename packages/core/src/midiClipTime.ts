/**
 * Where the notes of a MIDI clip are in time. A note holds beats, counted from
 * where the clip's notes begin; its seconds follow from the song's tempos and
 * are stored nowhere.
 */
import { beatOfUnits, beatUnits } from './beatTime';
import { clipTimeSeconds, clipTimeUnits } from './clipTime';
import type { SongTempo } from './tempoMap';
import type { MidiClip, MidiNoteData } from './types/clip';

/** The least a MIDI clip that is given no length is long, in quarter notes. */
const MIN_BEATS = 1;

/** A note where it is heard: in seconds from the start of its clip, not cut to the clip. */
export interface TimedNote {
  readonly note: MidiNoteData;
  /** Below 0 for a note that begins before the clip's window. */
  readonly start: number;
  readonly duration: number;
}

/**
 * The seconds of a beat on the clip-time grid, so that two places on one beat
 * are one time. Below beat 0, where the notes of a trimmed clip can begin, the
 * first tempo goes on.
 */
export function secondsAtBeat(tempo: Pick<SongTempo, 'beatToSeconds'>, beat: number): number {
  return clipTimeSeconds(clipTimeUnits(tempo.beatToSeconds(beat)));
}

/** What of a clip says where its notes are. */
export type NotesPlace = Pick<MidiClip, 'start' | 'offset' | 'startBeat' | 'offsetBeats'>;

/**
 * The beats a clip and its notes begin on; the notes' can be below 0. A clip
 * that has no beats yet (it is in no arrangement) is read by its seconds.
 */
export function clipAndNotesBeat(clip: NotesPlace, tempo: SongTempo): [number, number] {
  const { start, offset, startBeat, offsetBeats } = clip;
  if (startBeat != null && offsetBeats != null) {
    return [startBeat, beatOfUnits(beatUnits(startBeat) - beatUnits(offsetBeats))];
  }
  return [tempo.secondsToBeat(start), tempo.secondsToBeat(start - offset)];
}

/** Every note of the clip with its seconds, in the clip's order, at the tempos the clip lies on. */
export function timedNotes(clip: MidiClip, tempo: SongTempo): readonly TimedNote[] {
  const [clipBeat, begin] = clipAndNotesBeat(clip, tempo);
  const clipStart = tempo.beatToSeconds(clipBeat);
  const at = (beat: number) => tempo.beatToSeconds(begin + beat);
  return clip.midiNotes.map((note) => {
    const start = at(note.startBeat);
    return {
      note,
      start: start - clipStart,
      duration: at(note.startBeat + note.durationBeats) - start,
    };
  });
}

/** The beat the last note ends on, and at least 1: where a MIDI clip that is given no length ends. */
export function midiNotesEndBeat(notes: readonly MidiNoteData[]): number {
  return notes.reduce(
    (end, { startBeat, durationBeats }) => Math.max(end, startBeat + durationBeats),
    MIN_BEATS
  );
}
