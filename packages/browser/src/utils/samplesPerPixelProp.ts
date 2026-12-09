/**
 * The `samplesPerPixel` prop of both providers.
 *
 * The zoom only decides how the timeline is drawn, so a value that cannot be
 * drawn at (not a finite number above 0) draws the default with one warning,
 * as `<daw-editor samples-per-pixel>` does, and text is read by HTML's float
 * rules as that attribute is (`"512px"` is 512). Not given (`undefined`, `null`)
 * is the default without a warning. Whether a valid value is one of the
 * provider's zoom levels is not decided here.
 */
import {
  DEFAULT_SAMPLES_PER_PIXEL,
  POSITIVE_RULE,
  numberUnder,
  shownValue,
} from '@waveform-playlist/core';

// Messages already written, for the life of the page: the MediaElement
// provider reads its prop on every render.
const warned = new Set<string>();

export function drawnSamplesPerPixel(
  given: unknown,
  provider: 'WebAudioProvider' | 'MediaElementProvider'
): number {
  if (given == null) return DEFAULT_SAMPLES_PER_PIXEL;
  const value = numberUnder(given, POSITIVE_RULE);
  if (value !== null) return value;
  const message =
    `[waveform-playlist] <${provider}> samplesPerPixel ${shownValue(given)} is invalid — ` +
    `${DEFAULT_SAMPLES_PER_PIXEL} is used`;
  if (!warned.has(message)) {
    warned.add(message);
    console.warn(message);
  }
  return DEFAULT_SAMPLES_PER_PIXEL;
}

/** For tests: forget what has been warned, so each test sees its own warning. */
export function resetSamplesPerPixelWarnings(): void {
  warned.clear();
}
