import { isTimebase, shownValue } from '@waveform-playlist/core';
import type { Timebase, TrackKind } from '@waveform-playlist/core';

/**
 * The timebase a page gives (`caller` says where): `null` for none, and
 * `undefined`, with a warning, for a value that is none, or that a track of
 * `kind` does not take. The kind is left out while it can still change.
 */
export function declaredTimebase(
  given: unknown,
  caller: string,
  kind?: TrackKind
): Timebase | null | undefined {
  if (given == null) return null;
  if (!isTimebase(given)) {
    console.warn(
      `[dawcore] ${caller}: timebase must be 'seconds' or 'ticks', got ${shownValue(given)}; ignored`
    );
    return undefined;
  }
  if (given === 'seconds' && kind === 'midi') {
    console.warn(
      `[dawcore] ${caller}: a MIDI track's timebase is 'ticks', since its notes follow the tempo; 'seconds' is ignored`
    );
    return undefined;
  }
  return given;
}
