/**
 * How both editors draw the playhead line, beside its width
 * (`DEFAULT_PLAYHEAD_WIDTH`): the edge on its two sides, and its place on the
 * screen's pixels.
 *
 * A theme has a light and a dark colour side by side (the waveform and what is
 * behind it), and one line colour is rarely 3:1 against both (WCAG 1.4.11).
 * With a black or white edge beside the line, one of the two tones shows where
 * the other does not. The pair is 3:1 against every colour when the line and
 * its edge are 9:1 apart; a line of middle brightness, as the default themes
 * have, is less than that from black and from white, so against some
 * colours of middle brightness neither tone reaches 3:1.
 */

/** Width in pixels of the edge on each side of the playhead line. */
export const PLAYHEAD_EDGE_WIDTH = 1;

/** The relative luminance that contrasts equally with black and white: sqrt(1.05 * 0.05) - 0.05. */
const EQUAL_CONTRAST_LUMINANCE = 0.1791;

/** Turns a difference in luminance into 0 or 1, with nothing between that a colour can hit. */
const STEP = 100000;

/**
 * Black or white, whichever contrasts more with `color`, as a CSS colour. The
 * browser computes it, so `color` is any CSS colour, one with a `var()`
 * included. It keeps the alpha of `color`: a transparent playhead has a
 * transparent edge. A browser without relative colours draws no edge.
 */
export function playheadEdgeColor(color: string): string {
  const luminance = '(0.2126 * r + 0.7152 * g + 0.0722 * b)';
  const channel = `clamp(0, (${EQUAL_CONTRAST_LUMINANCE} - ${luminance}) * ${STEP}, 1)`;
  return `color(from ${color} srgb-linear ${channel} ${channel} ${channel})`;
}

/**
 * The CSS declarations that give a playhead line of `color` its edge:
 * `edgeColor`, or black or white by {@link playheadEdgeColor} when it is
 * missing or empty. An outline, because browsers put it on whole device
 * pixels at every zoom, as they do the line; a `box-shadow` is blurred at a
 * zoom of 1.25. The clip takes away the outline's top and bottom.
 */
export function playheadEdgeCss(color: string, edgeColor?: string): string {
  const edge = edgeColor || playheadEdgeColor(color);
  return `outline: ${PLAYHEAD_EDGE_WIDTH}px solid ${edge}; clip-path: inset(0 -${2 * PLAYHEAD_EDGE_WIDTH}px);`;
}

/**
 * Where a line at `px` is drawn: on the nearest whole device pixel, at most
 * half of one away. Between two, a browser spreads a 1 px line over both, at
 * about half its contrast. For the drawing only: a time or a position to
 * compute with keeps its own value.
 */
export function snapToDevicePixel(px: number, devicePixelRatio: number): number {
  return devicePixelRatio > 0 ? Math.round(px * devicePixelRatio) / devicePixelRatio : px;
}
