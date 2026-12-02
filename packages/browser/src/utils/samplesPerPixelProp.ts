/**
 * The `samplesPerPixel` prop of both providers.
 *
 * The zoom only decides how the timeline is drawn, so a value that cannot be
 * drawn at (not a finite number above 0) draws the default with one warning,
 * as `<daw-editor samples-per-pixel>` does. Not given (`undefined`, `null`)
 * is the default without a warning. Whether a valid value is one of the
 * provider's zoom levels is not decided here.
 */

/** The zoom a provider starts at when it is given none. */
export const DEFAULT_SAMPLES_PER_PIXEL_PROP = 1024;

// Messages already written, for the life of the page: the MediaElement
// provider reads its prop on every render.
const warned = new Set<string>();

/** The value as the warning shows it: text in quotes, anything else as `String` gives it. */
function shown(given: unknown): string {
  return typeof given === 'string' ? '"' + given + '"' : String(given);
}

export function drawnSamplesPerPixel(
  given: unknown,
  provider: 'WebAudioProvider' | 'MediaElementProvider'
): number {
  if (given == null) return DEFAULT_SAMPLES_PER_PIXEL_PROP;
  if (typeof given === 'number' && Number.isFinite(given) && given > 0) return given;
  const message =
    `[waveform-playlist] <${provider}> samplesPerPixel ${shown(given)} is invalid — ` +
    `${DEFAULT_SAMPLES_PER_PIXEL_PROP} is used`;
  if (!warned.has(message)) {
    warned.add(message);
    console.warn(message);
  }
  return DEFAULT_SAMPLES_PER_PIXEL_PROP;
}

/** For tests: forget what has been warned, so each test sees its own warning. */
export function resetSamplesPerPixelWarnings(): void {
  warned.clear();
}
