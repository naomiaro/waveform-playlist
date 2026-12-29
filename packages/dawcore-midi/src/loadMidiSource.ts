import type { ParsedMidiTrack } from './parseMidiFile';
import { parseSource } from './parseSource';

/** What an arrangement hands its `loadMidiSource` beside the file. */
export interface LoadMidiSourceContext {
  /** Aborts the fetch; the promise rejects with the signal's reason. */
  signal: AbortSignal;
  /** For a URL: how long the fetch may go without receiving data, in milliseconds. Default 30000. */
  stallTimeout?: number;
}

/**
 * The notes of a MIDI file, for the clips of an arrangement that name one: its
 * tracks that have notes, in the order `loadMidiTracks()` gives them. The
 * file's tempos are not read: the clips follow the song's.
 *
 * @example
 * const arrangement = useCreateArrangement(
 *   () => [{ ...createTrack({ name: 'Bass', kind: 'midi' }),
 *     clips: [{ kind: 'midi', id: 'bass', src: '/song.mid', midiTrack: 1 }] }],
 *   { loadMidiSource }
 * );
 */
export async function loadMidiSource(
  src: string | Blob,
  { signal, stallTimeout }: LoadMidiSourceContext
): Promise<{
  readonly tracks: readonly Pick<ParsedMidiTrack, 'name' | 'notes' | 'channel' | 'programNumber'>[];
}> {
  signal.throwIfAborted();
  const { tracks } = await parseSource('loadMidiSource', src, false, signal, stallTimeout);
  signal.throwIfAborted();
  return {
    tracks: tracks.map(({ name, notes, channel, programNumber }) => ({
      name,
      notes,
      channel,
      programNumber,
    })),
  };
}
