/**
 * How both editors draw a clip's trim handles (React's `ClipBoundary`,
 * `<daw-editor>`'s `.clip-boundary`). At rest a handle draws nothing. Under
 * the pointer and while it is dragged it draws a solid 2 px line of the
 * theme's handle colour (React's `clipBoundaryColor`, dawcore's
 * `--daw-clip-boundary-color`) on the clip's edge, and a band over the whole
 * handle of that colour mixed with `transparent` at one of these shares:
 * the band, not the line, tells a drag from a hover. The line is what
 * meets 3:1 against the clip under it, in the default themes.
 */

/** The share, in per cent, of the handle colour in the band of a hovered trim handle. */
export const CLIP_BOUNDARY_HOVER_SHARE = 20;

/** The share, in per cent, of the handle colour in the band of a dragged trim handle. */
export const CLIP_BOUNDARY_DRAG_SHARE = 40;
