import { rootFontSizePx } from '@waveform-playlist/core';

/** Width of a label character in ems of the label's font: an estimate for digits and colons. */
const LABEL_CHAR_EM = 0.625;
/** The ruler labels' font size in rem (`<daw-ruler>`'s `.label` rule). */
const LABEL_FONT_REM = 0.7;

/**
 * The width of one ruler label character in pixels, at the page's root font
 * size. `<daw-ruler>` and `<daw-grid>` both pass it to `getCachedMusicalTicks`,
 * so they ask for the same ticks and share its one entry. Both follow a change
 * of the root font size with `RootFontSizeController`.
 */
export function labelCharWidth(): number {
  return LABEL_CHAR_EM * LABEL_FONT_REM * rootFontSizePx();
}
