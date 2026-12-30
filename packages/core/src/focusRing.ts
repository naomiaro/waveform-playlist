import { FORCED_COLORS_QUERY, FORCED_SYSTEM_COLORS } from './forcedColors';
import { playheadEdgeColor } from './playheadLook';

/**
 * The width, in CSS pixels, of a control's focus ring in both editors: a solid
 * line in the theme's text colour (React's `textColor`; dawcore's
 * `--daw-controls-text`, `--daw-annotation-text-color` on the annotations, the
 * colour of its word on a control a page can put anywhere). The theme already
 * keeps that readable on what is behind it; the browser's own ring was under
 * 3:1 there in WebKit, in our runs.
 */
export const FOCUS_RING_WIDTH = 3;

/** The width, in CSS pixels, of the edge on each side of the ring on the timeline. */
const RING_EDGE_WIDTH = 1;

/**
 * How far, in CSS pixels, the name in a clip's header moves down while the
 * clip's focus ring is drawn, which would cover the top of its letters.
 */
export const FOCUSED_CLIP_NAME_SHIFT = 4;

/** `ringWidth`: of one side of the ring with its outer edge, where it has one. */
const insetOf = (px: number, ringWidth: number) =>
  `inset: ${px}px min(${px}px, 50% - ${ringWidth}px);`;

/**
 * The look of the focus ring on the timeline (a clip, an annotation box, the
 * scroll area), as CSS declarations for an element or a pseudo-element of its
 * own over what has the focus: what an element contains is painted over its own
 * outline. `inset` is how far inside its parent it is, `forcedInset` the same
 * in forced colours; where the parent is too narrow for the ring, the ring is
 * wider than the parent.
 *
 * It is the controls' ring in `color`, with a black or white edge on each side,
 * whichever contrasts more with it (`playheadEdgeColor`, which says where there
 * is none): a theme does not tie its text's colour to the waveform's, so the
 * ring alone can be lost on it. In forced colours it is one system colour with
 * no edge.
 */
export function edgedFocusRingCss(color: string, inset = 0, forcedInset = inset): string {
  const edge = playheadEdgeColor(color);
  return `
    position: absolute;
    ${insetOf(inset, FOCUS_RING_WIDTH + RING_EDGE_WIDTH)}
    pointer-events: none;
    box-sizing: border-box;
    border: ${RING_EDGE_WIDTH}px solid ${edge};
    box-shadow: inset 0 0 0 ${FOCUS_RING_WIDTH + RING_EDGE_WIDTH}px ${edge};
    outline: ${FOCUS_RING_WIDTH}px solid ${color};
    outline-offset: ${-(FOCUS_RING_WIDTH + RING_EDGE_WIDTH)}px;
    @media ${FORCED_COLORS_QUERY} {
      ${insetOf(forcedInset, FOCUS_RING_WIDTH)}
      border-width: 0;
      outline-color: ${FORCED_SYSTEM_COLORS.focusRing};
      outline-offset: ${-FOCUS_RING_WIDTH}px;
    }
  `;
}
