/**
 * The `playbackRate` prop of `MediaElementProvider`.
 *
 * A speed that cannot be played at (not a finite number above 0) plays at the
 * default with one warning, as an invalid `samplesPerPixel` draws the default
 * (`samplesPerPixelProp.ts`), and text is read by HTML's float rules, as
 * `<daw-player playback-rate>` reads it (`"1.5"` is 1.5). Not given (`undefined`, `null`) is the default
 * without a warning. A valid value is used as given: the prop is not clamped
 * to the 0.5–2 of `setPlaybackRate`.
 */
import { POSITIVE_RULE, numberUnder, shownValue } from '@waveform-playlist/core';

/** The speed the provider plays at when it is given none. */
export const DEFAULT_PLAYBACK_RATE_PROP = 1;

// Messages already written, for the life of the page: the provider reads its
// prop on every render.
const warned = new Set<string>();

export function playableRate(given: unknown): number {
  if (given == null) return DEFAULT_PLAYBACK_RATE_PROP;
  const value = numberUnder(given, POSITIVE_RULE);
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
