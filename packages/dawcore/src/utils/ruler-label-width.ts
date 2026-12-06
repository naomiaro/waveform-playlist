/** Root font size used when the page's cannot be read. */
const DEFAULT_ROOT_FONT_PX = 16;
/** Width of a label character in ems of the label's font: an estimate for digits and colons. */
const LABEL_CHAR_EM = 0.625;
/** The ruler labels' font size in rem (`<daw-ruler>`'s `.label` rule). */
const LABEL_FONT_REM = 0.7;

/**
 * The width of one ruler label character in pixels, at the page's root font
 * size. `<daw-ruler>` and `<daw-grid>` both pass it to `getCachedMusicalTicks`,
 * so they ask for the same ticks and share its one entry.
 */
export function labelCharWidth(): number {
  const rootFontPx = parseFloat(getComputedStyle(document.documentElement).fontSize);
  const fontPx = Number.isFinite(rootFontPx) && rootFontPx > 0 ? rootFontPx : DEFAULT_ROOT_FONT_PX;
  return LABEL_CHAR_EM * LABEL_FONT_REM * fontPx;
}
