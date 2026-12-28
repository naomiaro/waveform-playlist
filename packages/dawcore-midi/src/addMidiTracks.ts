import type { MusicalTime, NewTrack } from '@waveform-playlist/core';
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

export interface AddMidiTracksOptions {
  /**
   * Undo steps (default): one for the tracks and, before it, one for the tempos when the
   * song takes them. `false`: none, for the page's own content.
   */
  undoable?: boolean;
}

/**
 * Gives a song the tempos and time signatures of a MIDI file, when it has no
 * tracks and no tempo set: any other song keeps its own, and the file's notes
 * follow it. `addMidiTracks` and `<daw-editor>`'s `loadMidi()` both ask here.
 *
 * @returns whether the song took them.
 * @throws what `setMusicalTime()` throws: another tempo needs the song at rest.
 */
export function takeMidiTempos(
  arrangement: Pick<MidiArrangement, 'getTracks' | 'musicalTime' | 'setMusicalTime'>,
  musicalTime: MusicalTime,
  options: AddMidiTracksOptions = {}
): boolean {
  if (arrangement.getTracks().length > 0 || arrangement.musicalTime.tempos.length > 0) return false;
  if (musicalTime.tempos.length === 0 && musicalTime.meters.length === 0) return false;
  arrangement.setMusicalTime(musicalTime, { undoable: options?.undoable !== false });
  return true;
}

/**
 * Adds what `loadMidiTracks` loaded to an arrangement: its tracks and, in a song
 * with no tracks and no tempo set, its tempos and time signatures. An undo takes back
 * the tracks, which it can while the song plays, and the next one the tempos.
 * All or nothing: when a track or the tempos are refused (another tempo needs the
 * song at rest), or the playout adapter throws, the arrangement is as before and
 * the error is thrown.
 *
 * @example
 * addMidiTracks(arrangement, await loadMidiTracks('/song.mid'));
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
    tookTempos = takeMidiTempos(arrangement, loaded.musicalTime, { undoable });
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
