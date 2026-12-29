import {
  shownValue,
  tempoOf,
  type MusicalTime,
  type NewMidiClip,
  type NewTrack,
} from '@waveform-playlist/core';
import { SAME_PLACE, SAME_TEMPO, metersFrom, temposFrom } from './fileTime';
import type { LoadedMidi } from './loadMidiTracks';
import { withRegion, type FileStretch } from './tempoRegion';

interface StepOptions {
  undoable?: boolean;
}

/** What `addMidiTracks` uses of an arrangement (`createArrangement()`, `useCreateArrangement()`). */
export interface MidiArrangement {
  readonly musicalTime: MusicalTime;
  readonly inTransaction?: boolean;
  getTracks(): readonly { readonly id: string }[];
  addTrack(track: NewTrack, options?: StepOptions): void;
  removeTrack(trackId: string, options?: StepOptions): void;
  setMusicalTime(time: MusicalTime, options?: StepOptions): void;
  beginTransaction(): void;
  commitTransaction(): void;
  abortTransaction(): void;
}

/**
 * Whether a song takes the tempos and time signatures of a MIDI file:
 *
 * - `'ifUnset'`: a song with no tracks takes those it has not set, the tempos and
 *   the time signatures each on their own. One with tracks keeps its own.
 * - `'replace'`: any song takes both, in place of its own: 120 bpm or 4/4 where
 *   the file has none.
 * - `'region'`: any song takes both only where the file plays, up to the end of the
 *   bar its last note ends in (or its clips, when a `duration` made them shorter), and
 *   has its own again after that. The time signatures of the file only when it starts on
 *   a bar line of the song and the song's later ones stay on theirs.
 * - `'keep'`: no song does.
 */
export type MidiMusicalTimeChoice = 'ifUnset' | 'replace' | 'region' | 'keep';

export interface AddMidiTracksOptions {
  /**
   * Undo steps (default): one for the tracks and, before it, one for the tempos when the
   * song takes them. `false`: none, for the page's own content.
   */
  undoable?: boolean;
  /**
   * Whether the song takes the file's tempos and time signatures. Default `'ifUnset'`.
   * Left out, a console warning says so when the file sets a tempo where a song with
   * tracks has another.
   */
  musicalTime?: MidiMusicalTimeChoice;
}

type SongTime = Pick<MidiArrangement, 'getTracks' | 'musicalTime' | 'setMusicalTime'>;

const CHOICES: readonly unknown[] = ['ifUnset', 'replace', 'region', 'keep'];

type LoadedTime = Pick<LoadedMidi, 'tracks' | 'musicalTime'>;

/** Where the clips of a file are, all with one start, and how far its notes go. */
function stretchOf({ tracks }: LoadedTime): FileStretch {
  const clips = tracks.flatMap((track) => track.clips) as readonly NewMidiClip[];
  const { start, duration } = clips[0] ?? {};
  const lengthBeats = clips.reduce(
    (end, { midiNotes }) =>
      (midiNotes ?? []).reduce(
        (max, note) => Math.max(max, note.startBeat + note.durationBeats),
        end
      ),
    0
  );
  return { start: Number.isFinite(start) ? start! : 0, lengthBeats, duration };
}

/** The time a song has with a file loaded into it; null when it keeps its own. */
function timeWith(
  song: SongTime,
  loaded: LoadedTime,
  choice: MidiMusicalTimeChoice
): MusicalTime | null {
  const { musicalTime: file } = loaded;
  const own = song.musicalTime;
  if (choice === 'keep') return null;
  if (choice === 'region') return withRegion(own, file, stretchOf(loaded));
  const isReplaced = choice === 'replace';
  if (!isReplaced && song.getTracks().length > 0) return null;
  const takesTempos = isReplaced || (own.tempos.length === 0 && file.tempos.length > 0);
  const takesMeters = isReplaced || (own.meters.length === 0 && file.meters.length > 0);
  if (!takesTempos && !takesMeters) return null;
  const { start } = stretchOf(loaded);
  const tempos = takesTempos ? temposFrom(file, start) : own.tempos;
  return { tempos, meters: takesMeters ? metersFrom(file, start, tempos) : own.meters };
}

/** A warning when a file sets a tempo where the song it is added to has another. */
function warnOfOtherTempo(song: SongTime, loaded: LoadedTime): void {
  if (song.getTracks().length === 0) return;
  const inSong = tempoOf(song.musicalTime);
  const startBeat = inSong.secondsToBeat(stretchOf(loaded).start);
  const isPlayedAt = (beat: number, bpm: number) =>
    [beat, beat + SAME_PLACE].some((at) => Math.abs(inSong.bpmAt(at) - bpm) <= SAME_TEMPO);
  const other = (loaded.musicalTime?.tempos ?? [])
    .map(({ beat, bpm }) => ({ beat: startBeat + beat, bpm }))
    .find(({ beat, bpm }) => Number.isFinite(bpm) && !isPlayedAt(beat, bpm));
  if (!other) return;
  const shown = (bpm: number) => Number(bpm.toFixed(2));
  console.warn(
    `[waveform-playlist] a MIDI file is at ${shown(other.bpm)} bpm at beat ${shown(other.beat)} of the song ` +
      `it is added to, which plays at ${shown(inSong.bpmAt(other.beat))} there. Its notes follow the song. ` +
      'musicalTime: \'region\' (musical-time="region" in HTML) gives the song the tempos of the file ' +
      "where the file plays, 'replace' the whole song; 'ifUnset' or 'keep' keeps those of the song " +
      'without this warning'
  );
}

/**
 * Gives a song the tempos and time signatures of a MIDI file, as
 * `options.musicalTime` says. The notes of the file follow the song's tempo either
 * way. `addMidiTracks` and `<daw-editor>`'s `loadMidi()` both ask here.
 *
 * @param loaded what `loadMidiTracks` loaded: its clips say where the file is in the song.
 * @returns `false` when the song keeps its own; always `true` for `'replace'`.
 * @throws what `setMusicalTime()` throws: another tempo needs the song at rest.
 * @throws RangeError for a `musicalTime` that is none of the four.
 */
export function takeMidiTempos(
  arrangement: SongTime,
  loaded: Pick<LoadedMidi, 'tracks' | 'musicalTime'>,
  options: AddMidiTracksOptions = {}
): boolean {
  const choice = options?.musicalTime ?? 'ifUnset';
  if (!CHOICES.includes(choice)) {
    throw new RangeError(
      `[waveform-playlist] musicalTime must be 'ifUnset', 'replace', 'region' or 'keep', got ${shownValue(choice)}`
    );
  }
  const time = timeWith(arrangement, loaded, choice);
  if (!time) {
    if (options?.musicalTime == null) warnOfOtherTempo(arrangement, loaded);
    return false;
  }
  arrangement.setMusicalTime(time, { undoable: options?.undoable !== false });
  return true;
}

/**
 * Adds what `loadMidiTracks` loaded to an arrangement: its tracks and,
 * as `options.musicalTime` says, its tempos and time signatures (left out: those a
 * song with no tracks has not set). An undo takes back
 * the tracks, which it can while the song plays, and the next one the tempos.
 * All or nothing: when a track or the tempos are refused (another tempo needs the
 * song at rest), or the playout adapter throws, the arrangement is as before and
 * the error is thrown. With `undoable: false`, a load that fails once it has set
 * other tempos leaves no earlier undo step that would bring back a tempo.
 *
 * @example
 * addMidiTracks(arrangement, await loadMidiTracks('/song.mid'));
 * // The song keeps its own tempos, whatever it has:
 * addMidiTracks(arrangement, await loadMidiTracks('/more.mid'), { musicalTime: 'keep' });
 */
export function addMidiTracks(
  arrangement: MidiArrangement,
  loaded: Pick<LoadedMidi, 'tracks' | 'musicalTime'>,
  options: AddMidiTracksOptions = {}
): void {
  const undoable = options?.undoable !== false;
  const isOwnStep = undoable && arrangement.inTransaction !== true;
  const before = arrangement.musicalTime;
  const held = new Set(arrangement.getTracks().map(({ id }) => id));
  let tookTempos = false;
  if (isOwnStep) arrangement.beginTransaction();
  try {
    tookTempos = takeMidiTempos(arrangement, loaded, {
      undoable,
      musicalTime: options?.musicalTime,
    });
    for (const track of loaded.tracks) arrangement.addTrack(track, { undoable });
  } catch (error) {
    if (isOwnStep) {
      cleanUp(() => arrangement.abortTransaction());
    } else {
      const added = loaded.tracks.filter(({ id }) => !held.has(id)).map(({ id }) => id);
      for (const { id } of arrangement.getTracks().filter((track) => added.includes(track.id))) {
        cleanUp(() => arrangement.removeTrack(id, { undoable: false }));
      }
      if (tookTempos) cleanUp(() => arrangement.setMusicalTime(before, { undoable }));
    }
    throw error;
  }
  if (isOwnStep) arrangement.commitTransaction();
}

/** The error that stopped the load is the one to throw, not one of putting things back. */
function cleanUp(step: () => void): void {
  try {
    step();
  } catch (error) {
    console.warn(`[waveform-playlist] addMidiTracks: putting the song back: ${String(error)}`);
  }
}
