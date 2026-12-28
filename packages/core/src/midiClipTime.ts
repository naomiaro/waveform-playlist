/**
 * Where the notes of a MIDI clip are in time. A note holds beats, counted from
 * where the clip's notes begin; its seconds follow from the song's tempos and
 * are stored nowhere.
 */
import { clipTimeSeconds, clipTimeUnits } from './clipTime';
import type { MidiClip, MidiNoteData } from './types/clip';
import type { SnapTempo } from './utils/snap';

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
 * The seconds of a tick on the clip-time grid, so that two places on one tick
 * are one time. Below tick 0, where the notes of a trimmed clip can begin, the
 * first tempo goes on.
 */
export function secondsAtTick(tempo: SnapTempo, tick: number): number {
  return clipTimeSeconds(clipTimeUnits(tempo.ticksToSeconds(tick)));
}

/** What of a clip says where its notes are. */
export type NotesPlace = Pick<MidiClip, 'start' | 'offset' | 'startTick' | 'offsetTicks'>;

/**
 * The ticks a clip and its notes begin on; the notes' can be below 0. A clip
 * that no engine has given ticks yet is read by its seconds.
 */
export function clipAndNotesTick(clip: NotesPlace, tempo: SnapTempo): [number, number] {
  const { start, offset, startTick, offsetTicks } = clip;
  if (startTick != null && offsetTicks != null) return [startTick, startTick - offsetTicks];
  return [tempo.secondsToTicks(start), tempo.secondsToTicks(start - offset)];
}

/** Every note of the clip with its seconds, in the clip's order, at the tempos the clip lies on. */
export function timedNotes(clip: MidiClip, tempo: SnapTempo): readonly TimedNote[] {
  const [clipTick, begin] = clipAndNotesTick(clip, tempo);
  const clipStart = tempo.ticksToSeconds(clipTick);
  const at = (beat: number) => tempo.ticksToSeconds(begin + beat * tempo.ppqn);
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
