/**
 * The `playbackRate` prop of `MediaElementProvider`.
 *
 * Read with core's `PLAYBACK_RATE_RULE`, as `<daw-player playback-rate>` reads
 * it: any finite number, text by HTML's float rules (`"1.5"` is 1.5). What is
 * not a number plays at the default with one warning. Not given (`undefined`,
 * `null`) is the default without a warning. Which rates play is the audio
 * element's decision: the player warns about a rate it refuses (#1185).
 */
import { PLAYBACK_RATE_RULE, numberUnder, shownValue } from '@waveform-playlist/core';

/** The speed the provider plays at when it is given none. */
export const DEFAULT_PLAYBACK_RATE_PROP = 1;

// Messages already written, for the life of the page: the provider reads its
// prop on every render.
const warned = new Set<string>();

export function playableRate(given: unknown): number {
  if (given == null) return DEFAULT_PLAYBACK_RATE_PROP;
  const value = numberUnder(given, PLAYBACK_RATE_RULE);
  if (value !== null) return value;
  const message =
    `[waveform-playlist] <MediaElementProvider> playbackRate ${shownValue(given)} is invalid — ` +
    `${DEFAULT_PLAYBACK_RATE_PROP} is used`;
  if (!warned.has(message)) {
    warned.add(message);
    console.warn(message);
  }
  return DEFAULT_PLAYBACK_RATE_PROP;
}

/** For tests: forget what has been warned, so each test sees its own warning. */
export function resetPlaybackRateWarnings(): void {
  warned.clear();
}
