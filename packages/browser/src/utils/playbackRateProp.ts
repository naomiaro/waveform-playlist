/**
 * The `playbackRate` prop of `MediaElementProvider`.
 *
 * A speed that cannot be played at (not a finite number above 0) plays at the
 * default with one warning, as an invalid `samplesPerPixel` draws the default
 * (`samplesPerPixelProp.ts`). Not given (`undefined`, `null`) is the default
 * without a warning. A valid value is used as given: the prop is not clamped
 * to the 0.5–2 of `setPlaybackRate`.
 */

/** The speed the provider plays at when it is given none. */
export const DEFAULT_PLAYBACK_RATE_PROP = 1;

// Messages already written, for the life of the page: the provider reads its
// prop on every render.
const warned = new Set<string>();

function shown(given: unknown): string {
  return typeof given === 'string' ? '"' + given + '"' : String(given);
}

export function playableRate(given: unknown): number {
  if (given == null) return DEFAULT_PLAYBACK_RATE_PROP;
  if (typeof given === 'number' && Number.isFinite(given) && given > 0) return given;
  const message =
    `[waveform-playlist] <MediaElementProvider> playbackRate ${shown(given)} is invalid — ` +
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
