/**
 * How both editors draw two states of a track button (React's track-control
 * `Button`, dawcore's `<daw-mute-button>`, `<daw-solo-button>`, and the
 * remove and move buttons and the grip of both).
 */

/**
 * The share, in per cent, of its colours an unavailable track button keeps
 * (`aria-disabled="true"`, #726): its text, fill and border are mixed with
 * `transparent` at this share, and content the page puts into it (React
 * children, dawcore's slotted content) takes an opacity of this share / 100.
 * Never an opacity on the button itself, which would fade its focus ring:
 * the button keeps focus (#1108).
 */
export const UNAVAILABLE_TRACK_BUTTON_SHARE = 30;

/**
 * How far, in CSS pixels, the browser's focus ring of a pressed toggle
 * (Mute, Solo) is drawn outside the button: at 0 it lands on the pressed
 * fill, which it does not reach 3:1 against; outside, it borders the strip.
 */
export const PRESSED_FOCUS_RING_OFFSET = 2;
