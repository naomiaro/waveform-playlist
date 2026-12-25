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

import { FORCED_COLORS_QUERY } from './forcedColors';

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
 * The CSS rules that give a playhead line of `color` its edge, to be nested in
 * the line's own rule (the line is positioned): `edgeColor`, or black or white
 * by {@link playheadEdgeColor} when it is missing or empty. None in forced
 * colours, where the line is a system colour, nor on paper: a printer leaves
 * out a background and not a border, so the edge would print without the line.
 *
 * Each side is the border of a box of its own, because browsers cut a border
 * to whole device pixels. Firefox blurs one side of an `outline` or a
 * `box-shadow` at many places at a zoom of 1.1 to 1.75. The left one is moved
 * into place with a transform: WebKit blurs it at a ratio of 1.1, 1.25 and 2.5
 * when it is placed with `right: 100%`.
 */
export function playheadEdgeCss(color: string, edgeColor?: string): string {
  const edge = edgeColor || playheadEdgeColor(color);
  return `
    &::before, &::after {
      content: '';
      position: absolute;
      top: 0;
      bottom: 0;
      border-left: ${PLAYHEAD_EDGE_WIDTH}px solid ${edge};
    }
    &::before { left: 0; transform: translateX(-100%); }
    &::after { left: 100%; }
    @media print, ${FORCED_COLORS_QUERY} {
      &::before, &::after { display: none; }
    }
  `;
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

/**
 * How wide a line of `width` CSS pixels is drawn: a whole number of device
 * pixels, 1 at least. A 1 px line at a zoom of 1.25 is otherwise 1.25 device
 * pixels, and what is beside it does not start on a pixel.
 */
export function snapWidthToDevicePixel(width: number, devicePixelRatio: number): number {
  return devicePixelRatio > 0
    ? Math.max(1, Math.round(width * devicePixelRatio)) / devicePixelRatio
    : width;
}
