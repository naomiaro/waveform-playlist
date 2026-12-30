import { FOCUS_RING_WIDTH } from './focusRing';

/**
 * How both editors draw the unavailable and focused states of their track
 * and transport controls. The track buttons that can be unavailable are, in
 * React, Mute (while a take records onto its track) and the reorder rail's
 * move buttons (Solo and the remove button, `CloseButton`, have no
 * unavailable state); in dawcore, `<daw-mute-button>`, `<daw-solo-button>`,
 * `<daw-remove-track-button>`, `<daw-move-track-button>` and
 * `<daw-track-grip>`.
 */

/**
 * The share, in per cent, of its colours an unavailable track button keeps
 * (`aria-disabled="true"`, #726): its text, fill and border are mixed with
 * `transparent` at this share, and content the page puts into it (React
 * children, dawcore's slotted content) takes an opacity of this share / 100.
 * Never an opacity on the button itself, which would fade its focus ring:
 * the button keeps focus (#1108). The track sliders take it too: dawcore's
 * `<daw-volume-slider>` and `<daw-pan-slider>` on their track and thumb
 * while unavailable, React's track-control `Slider` while `disabled`.
 */
export const UNAVAILABLE_TRACK_BUTTON_SHARE = 30;

/**
 * The share, in per cent, of its colours an unavailable transport button
 * keeps (React's `BaseControlButton`: Play, Pause, Stop, the zoom and
 * export buttons; dawcore's transport buttons), in the same way as
 * {@link UNAVAILABLE_TRACK_BUTTON_SHARE}.
 */
export const UNAVAILABLE_TRANSPORT_BUTTON_SHARE = 40;

/**
 * How far, in CSS pixels, the focus ring of a toggle (Mute, Solo), pressed or
 * not, is drawn outside the button: at 0 it would touch the pressed fill, or
 * React's solid hover fill, which is the ring's own colour; outside, it
 * borders the strip.
 */
export const TOGGLE_FOCUS_RING_OFFSET = 2;

/**
 * The smallest side, in CSS pixels, of a track control's pointer target in
 * both editors (WCAG 2.5.8, Target Size (Minimum)): Mute, Solo, remove, the
 * track menu, the grip, the move buttons and the Volume and Pan sliders are at
 * least this wide and high. Each control's own box has the size, so the
 * targets of two controls next to each other do not overlap. A clip's header is
 * this high too (`DEFAULT_CLIP_HEADER_HEIGHT`).
 */
export const MIN_TARGET_SIZE = 24;

/**
 * Where, in CSS pixels, the focus ring of a track control with no
 * fill of its own is drawn (the sliders, remove, the grip, and React's move
 * buttons and track menu button): inside the control's box. Those boxes meet
 * the edges of a track's panel, which clips what is drawn outside it.
 */
export const INSET_FOCUS_RING_OFFSET = -FOCUS_RING_WIDTH;

/** The heights from {@link trackSliderMinHeights}, in CSS pixels. */
export interface TrackSliderMinHeights {
  readonly volume: number;
  readonly pan: number;
}

/** What a track's panel keeps for a 1 px line above and one below its rows. */
const PANEL_LINES = 2;

/**
 * The least height, in CSS pixels, of a track for each slider to be drawn
 * whole in its controls, with `otherRows` the height of everything else in
 * them (the row with the name, the buttons, an app's own content) and 2 px
 * for lines: a track of one height shows the same sliders in both editors
 * (`<daw-editor>` draws one line, and the other pixel stays free). Each slider
 * is one {@link MIN_TARGET_SIZE} high, and the pan slider is the lower one, so
 * it is the first that does not fit. In a lower panel both editors leave the
 * slider out instead of cutting a control or the track's name; a slider that
 * has the focus, or is being dragged, stays until that ends. Count a line as
 * 1 CSS px: a browser zoomed out draws it thicker, which is not a reason to
 * leave a slider out.
 */
export function trackSliderMinHeights(otherRows: number): TrackSliderMinHeights {
  const volume = otherRows + PANEL_LINES + MIN_TARGET_SIZE;
  return { volume, pan: volume + MIN_TARGET_SIZE };
}
