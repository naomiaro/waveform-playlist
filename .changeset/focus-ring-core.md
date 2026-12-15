---
'@waveform-playlist/core': minor
---

Two values both editors draw their track buttons with (#1108): `UNAVAILABLE_TRACK_BUTTON_SHARE` (30), the per cent of its colours an unavailable track button (`aria-disabled`) keeps, which content in it takes as an opacity (30 / 100); and `PRESSED_FOCUS_RING_OFFSET` (2), how many px outside its fill a pressed Mute or Solo draws the browser's focus ring, which on the fill was under 3:1.

`FORCED_SYSTEM_COLORS.focusRing`'s description names the parts that use it: the annotation list rows, and the sliders, the select and the pressed toggle, which opt out of forced colours.
