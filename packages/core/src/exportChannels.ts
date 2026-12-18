import { shownValue } from './shownValue';

/** How many channels an export has: a WAV file, or the buffer a page encodes itself. */
export type ExportChannels = 1 | 2;

/**
 * The channels of an export when the caller asks for none: two, as live
 * playback has. In one channel an effect that makes a stereo signal is mixed
 * down, and the two sides of Tone's `Tremolo` on a centred mono track add up
 * to a steady level (#942).
 */
export const DEFAULT_EXPORT_CHANNELS: ExportChannels = 2;

/**
 * The channel count both editors' exports render with: `given` when it is 1 or
 * 2, `DEFAULT_EXPORT_CHANNELS` when it is not given (`undefined` or `null`).
 * Anything else throws a `TypeError`, a numeric string included.
 */
export function exportChannelCount(given: unknown): ExportChannels {
  if (given === undefined || given === null) return DEFAULT_EXPORT_CHANNELS;
  if (given === 1 || given === 2) return given;
  throw new TypeError(
    '[waveform-playlist] export: channels must be 1 or 2, got ' + shownValue(given)
  );
}
