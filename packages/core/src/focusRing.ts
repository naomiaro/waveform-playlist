import { FORCED_COLORS_QUERY, FORCED_SYSTEM_COLORS } from './forcedColors';
import { playheadEdgeColor } from './playheadLook';

/**
 * The width, in CSS pixels, of a control's focus ring in both editors: a solid
 * line in the theme's text colour (React's `textColor`, dawcore's
 * `--daw-controls-text`), which the theme already keeps readable on what is
 * behind it. The browser's own ring is under 3:1 there in Safari's engine.
 */
export const FOCUS_RING_WIDTH = 3;

/** The width, in CSS pixels, of the edge on each side of the ring on the timeline. */
const RING_EDGE_WIDTH = 1;

/**
 * The look of the focus ring on the timeline (a clip, an annotation box, the
 * scroll area), as CSS declarations for a positioned box that lies over what
 * has the focus. It is the controls' ring in `color`, with a black or white
 * edge on each side, whichever contrasts more with it: a theme does not tie its
 * text's colour to the waveform's, and where one of the two does not show the
 * other does. It is drawn inside the box, whose parents clip.
 *
 * On a box of its own, not on the focused element: what an element contains is
 * painted over its own outline.
 */
export function edgedFocusRingCss(color: string): string {
  const edge = playheadEdgeColor(color);
  return `
    pointer-events: none;
    box-sizing: border-box;
    border: ${RING_EDGE_WIDTH}px solid ${edge};
    box-shadow: inset 0 0 0 ${FOCUS_RING_WIDTH + RING_EDGE_WIDTH}px ${edge};
    outline: ${FOCUS_RING_WIDTH}px solid ${color};
    outline-offset: ${-(FOCUS_RING_WIDTH + RING_EDGE_WIDTH)}px;
    @media ${FORCED_COLORS_QUERY} {
      border-width: 0;
      outline-color: ${FORCED_SYSTEM_COLORS.focusRing};
    }
  `;
}
