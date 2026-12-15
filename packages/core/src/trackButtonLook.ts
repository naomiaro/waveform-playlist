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
 * How far, in CSS pixels, the browser's focus ring of a toggle (Mute,
 * Solo), pressed or not, is drawn outside the button: at 0 it lands on the
 * pressed fill, or on React's solid hover fill under the pointer, which it
 * does not reach 3:1 against; outside, it borders the strip.
 */
export const TOGGLE_FOCUS_RING_OFFSET = 2;
