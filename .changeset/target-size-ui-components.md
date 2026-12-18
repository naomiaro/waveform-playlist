---
'@waveform-playlist/ui-components': minor
'@waveform-playlist/browser': minor
---

The track controls are pointer targets of at least 24 × 24 CSS px (#1111, WCAG 2.5.8): Mute and Solo are 24 px high (they were 22), the remove button is 24 × 24 px (it was 20 × 16), the track menu's button 24 × 24 px (24 × 20), the three buttons of the reorder rail 24 × 24 px each with no gap (16 × 14, 16 × 20 and 16 × 14), and the input of the Volume and Pan sliders 24 px high (5), with the same 5 px line and 14 px thumb drawn in it.

To make room, `ButtonGroup` and `SliderWrapper` have no bottom margin and take no height from the page's `line-height`. The default panel fits a 100 px track as before; its sliders are spaced 24 px apart. Beside a `<TrackReorderGrip />` the panel keeps 24 px free on both sides (it was 18), so its sliders are 9 px shorter in a 200 px column. The focus ring of the sliders, the remove button and the rail's buttons is drawn inside the control, where the panel's edge does not cut it.
