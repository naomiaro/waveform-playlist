/**
 * Label spacing shared by the time and beats rulers. Internal to core: not
 * exported from the package entry.
 */

/** Width of one label character in pixels at the default font size (11.2 px). */
export const DEFAULT_LABEL_CHAR_WIDTH = 7;

/** Space added to a label's estimated width, in pixels. */
const LABEL_PADDING = 8;

/** Powers of two tried by {@link labelStride}: 2^0 to 2^1023. */
const MAX_STRIDE_TURNS = 1024;

/** The label character width to use: the given one when it is a finite number above 0, else 7. */
export function resolveLabelCharWidth(charWidth: number | undefined): number {
  return charWidth !== undefined && Number.isFinite(charWidth) && charWidth > 0
    ? charWidth
    : DEFAULT_LABEL_CHAR_WIDTH;
}

/** A label's estimated width in pixels, from its own text. */
export function estimateLabelWidth(text: string, charWidth = DEFAULT_LABEL_CHAR_WIDTH): number {
  return charWidth * text.length + LABEL_PADDING;
}

/**
 * The smallest power of two `k` from 1 with `k * gapPx >= minPx`, or 0 when no
 * power of two up to 2^1023 reaches it (including a gap that is 0 or not a number).
 */
export function labelStride(gapPx: number, minPx: number): number {
  let stride = 1;
  for (let turn = 0; turn < MAX_STRIDE_TURNS; turn++) {
    if (stride * gapPx >= minPx) return stride;
    stride *= 2;
  }
  return 0;
}
