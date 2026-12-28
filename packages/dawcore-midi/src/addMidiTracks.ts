import { shownValue, type MusicalTime, type NewTrack } from '@waveform-playlist/core';
import type { LoadedMidi } from './loadMidiTracks';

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
 *   the time signatures each on their own. One with tracks keeps its own, and so
 *   does one with several tempos or time signatures in ticks of no known ppqn
 *   (`musicalTime.ppqn` left out, before the first engine).
 * - `'replace'`: any song takes both, in place of its own: 120 bpm or 4/4 where
 *   the file has none.
 * - `'keep'`: no song does.
 */
export type MidiMusicalTimeChoice = 'ifUnset' | 'replace' | 'keep';

export interface AddMidiTracksOptions {
  /**
   * Undo steps (default): one for the tracks and, before it, one for the tempos when the
   * song takes them. `false`: none, for the page's own content.
   */
  undoable?: boolean;
  /** Whether the song takes the file's tempos and time signatures. Default `'ifUnset'`. */
  musicalTime?: MidiMusicalTimeChoice;
}

type SongTime = Pick<MidiArrangement, 'getTracks' | 'musicalTime' | 'setMusicalTime'>;

const CHOICES: readonly unknown[] = ['ifUnset', 'replace', 'keep'];

/** What ticks are counted in when neither list says it: both are then on one tick, or in the same. */
const DEFAULT_PPQN = 960;

const greatestDivisor = (a: number, b: number): number => (b === 0 ? a : greatestDivisor(b, a % b));

const countedBy =
  (factor: number) =>
  <T extends { readonly tick: number }>(entry: T): T => ({ ...entry, tick: entry.tick * factor });

/** The tempos of one and the time signatures of another, in ticks that are whole in both. */
function joined(withTempos: MusicalTime, withMeters: MusicalTime): MusicalTime {
  const { tempos, ppqn: ofTempos = withMeters.ppqn ?? DEFAULT_PPQN } = withTempos;
  const { meters, ppqn: ofMeters = ofTempos } = withMeters;
  const ppqn = (ofTempos / greatestDivisor(ofTempos, ofMeters)) * ofMeters;
  const isCounted = withTempos.ppqn !== undefined || withMeters.ppqn !== undefined;
  return {
    ...(isCounted && { ppqn }),
    tempos: tempos.map(countedBy(ppqn / ofTempos)),
    meters: meters.map(countedBy(ppqn / ofMeters)),
  };
}

/** The time a song has with a file loaded into it; null when it keeps its own. */
function timeWith(song: SongTime, file: MusicalTime, choice: MidiMusicalTimeChoice) {
  if (choice === 'keep') return null;
  if (choice === 'replace') return file;
  if (song.getTracks().length > 0) return null;
  const own = song.musicalTime;
  const takesTempos = own.tempos.length === 0 && file.tempos.length > 0;
  const takesMeters = own.meters.length === 0 && file.meters.length > 0;
  if (!takesTempos && !takesMeters) return null;
  if (own.tempos.length === 0 && own.meters.length === 0) return file;
  // Changes in ticks that only the first engine will count cannot be put beside others.
  const isUncounted = own.ppqn === undefined && file.ppqn !== undefined;
  if (isUncounted && [...own.tempos, ...own.meters].some(({ tick }) => tick > 0)) return null;
  return takesTempos ? joined(file, own) : joined(own, file);
}

/**
 * Gives a song the tempos and time signatures of a MIDI file, as
 * `options.musicalTime` says. The notes of the file follow the song's tempo either
 * way. `addMidiTracks` and `<daw-editor>`'s `loadMidi()` both ask here.
 *
 * @returns `false` when the song keeps its own; always `true` for `'replace'`.
 * @throws what `setMusicalTime()` throws: another tempo needs the song at rest.
 * @throws RangeError for a `musicalTime` that is none of the three.
 */
export function takeMidiTempos(
  arrangement: SongTime,
  musicalTime: MusicalTime,
  options: AddMidiTracksOptions = {}
): boolean {
  const choice = options?.musicalTime ?? 'ifUnset';
  if (!CHOICES.includes(choice)) {
    throw new RangeError(
      `[waveform-playlist] musicalTime must be 'ifUnset', 'replace' or 'keep', got ${shownValue(choice)}`
    );
  }
  const time = timeWith(arrangement, musicalTime, choice);
  if (!time) return false;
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
    tookTempos = takeMidiTempos(arrangement, loaded.musicalTime, {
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
