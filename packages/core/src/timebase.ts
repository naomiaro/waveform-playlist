/** What places the clips of a track: their seconds, or their ticks (`ClipTrack.timebase`). */
import { shownValue } from './shownValue';
import { trackKind } from './trackKind';
import type { ClipTrack, Timebase } from './types';

export const isTimebase = (value: unknown): value is Timebase =>
  value === 'seconds' || value === 'ticks';

/**
 * What places the clips of `track`: its own `timebase`, else ticks for a MIDI
 * track, else `audio`, what the audio of the song goes by.
 */
export function timebaseOf(track: Pick<ClipTrack, 'kind' | 'timebase'>, audio: Timebase): Timebase {
  return track.timebase ?? (trackKind(track) === 'midi' ? 'ticks' : audio);
}

/**
 * Throws a `TypeError` for a `timebase` that is none, and for `'seconds'` on a
 * MIDI track: its notes are in beats, and would move inside a clip that stays.
 */
export function assertTimebase(track: Pick<ClipTrack, 'id' | 'kind' | 'timebase'>): void {
  const { timebase } = track;
  if (timebase == null) return;
  if (!isTimebase(timebase)) {
    throw new TypeError(
      `[waveform-playlist] Track "${track.id}": timebase must be 'seconds' or 'ticks', got ${shownValue(timebase)}`
    );
  }
  if (timebase === 'seconds' && trackKind(track) === 'midi') {
    throw new TypeError(
      `[waveform-playlist] Track "${track.id}": a MIDI track's timebase is 'ticks', got 'seconds'. Its notes follow the tempo`
    );
  }
}
