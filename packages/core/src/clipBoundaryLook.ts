/**
 * How both editors draw a clip's trim handles (React's `ClipBoundary`,
 * `<daw-editor>`'s `.clip-boundary`). At rest a handle draws nothing. Under
 * the pointer it draws a solid line of the theme's handle colour (React's
 * `clipBoundaryColor`, dawcore's `--daw-clip-boundary-color`) on the clip's
 * edge, and while it is dragged the same line, wider: the width tells a drag
 * from a hover. Nothing else is drawn over the clip. In the default themes
 * the line is 3:1 against the clip's colours on its inner side; its outer
 * side borders the row, the grid or the next clip, and is not held to 3:1.
 */

/** The width, in CSS pixels, of a hovered trim handle's line. */
export const CLIP_BOUNDARY_LINE_WIDTH = 2;

/** The width, in CSS pixels, of a dragged trim handle's line. */
export const CLIP_BOUNDARY_DRAG_LINE_WIDTH = 4;

/** The width, in CSS pixels, of a trim handle. */
export const CLIP_BOUNDARY_HANDLE_WIDTH = 8;

/** The width, in CSS pixels, of a trim handle where a view is touch-optimized. */
export const CLIP_BOUNDARY_TOUCH_HANDLE_WIDTH = 24;
