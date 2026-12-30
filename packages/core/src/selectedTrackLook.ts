/**
 * How both editors mark the selected track, beside its tinted background: a
 * bar at the start of the track's controls, and a line along the top and the
 * bottom of the whole track, controls and timeline row alike, in the theme's
 * indicator colour (React's `selectedTrackIndicatorColor`, dawcore's
 * `--daw-selected-track-indicator-color`). The tint alone is under 3:1 against
 * an unselected track (WCAG 2.2, 1.4.11). In the default themes the mark is
 * 3:1 against the selected track's backgrounds, clip header and bars, but not
 * everywhere a line crosses a MIDI note, a fade or a spectrogram. The track
 * above and the one below border its outer side, which is not held to 3:1.
 *
 * In forced colours the tint is gone and the mark takes
 * `FORCED_SYSTEM_COLORS.selectedTrack`, with a wider bar: a thin line is hard
 * to tell from the borders the forced palette draws.
 */

/** The width, in CSS pixels, of the bar at the start of the selected track's controls. */
export const SELECTED_TRACK_BAR_WIDTH = 4;

/** The bar's width, in CSS pixels, in forced colours. */
export const FORCED_SELECTED_TRACK_BAR_WIDTH = 6;

/** The width, in CSS pixels, of the lines along the top and the bottom of the selected track. */
export const SELECTED_TRACK_LINE_WIDTH = 2;
