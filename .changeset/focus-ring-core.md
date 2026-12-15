---
'@waveform-playlist/core': minor
---

Three values both editors draw their track and transport controls with (#1108): `UNAVAILABLE_TRACK_BUTTON_SHARE` (30), the per cent of its colours an unavailable track button (`aria-disabled`) or track slider keeps, which content in it takes as an opacity (30 / 100); `UNAVAILABLE_TRANSPORT_BUTTON_SHARE` (40), the same for a transport button; and `TOGGLE_FOCUS_RING_OFFSET` (2), how many px outside the button Mute or Solo, pressed or not, draws the browser's focus ring, which was under 3:1 on a pressed fill and on React's solid hover fill.

`FORCED_SYSTEM_COLORS.focusRing`'s description names the parts that use it: the annotation list rows, and the sliders, the select and the pressed toggle, which opt out of forced colours.
