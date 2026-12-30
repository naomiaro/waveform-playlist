---
'@waveform-playlist/core': minor
---

Three values both editors draw their track and transport controls with (#1108): `UNAVAILABLE_TRACK_BUTTON_SHARE` (30), the per cent of its colours an unavailable track button (`aria-disabled`) or track slider keeps, which content in it takes as an opacity (30 / 100); `UNAVAILABLE_TRANSPORT_BUTTON_SHARE` (40), the same for a transport button; and `TOGGLE_FOCUS_RING_OFFSET` (2), how many px outside the button Mute or Solo, pressed or not, draws the focus ring, which on the button's edge would be under 3:1 on a pressed fill and on React's solid hover fill.

`FOCUS_RING_WIDTH` (3) is the px of the focus ring of both editors, and `edgedFocusRingCss(color, inset, forcedInset)` returns the CSS declarations of the ring on the timeline (a clip, an annotation box, the scroll area): the ring in `color`, with a 1 px black or white edge on each side, the given px inside its parent. `FOCUSED_CLIP_NAME_SHIFT` (3) is how far a focused clip's name moves down, off its ring.
