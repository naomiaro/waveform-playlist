---
'@waveform-playlist/ui-components': minor
'@waveform-playlist/browser': major
---

The track controls are pointer targets of at least 24 × 24 CSS px (#1111, WCAG 2.5.8): Mute and Solo are 24 px high (they were 22), the remove button is 24 × 24 px (it was 20 × 16), the track menu's button 24 × 24 px (24 × 20), the three buttons of the reorder rail 24 × 24 px each with no gap (16 × 14, 16 × 20 and 16 × 14), and the input of the Volume and Pan sliders 24 px high (5), with a 5 px line and a 14 px thumb drawn in it.

A track is 100 px high by default (core's `DEFAULT_WAVE_HEIGHT`; it was 80), under both providers and in ui-components' `Channel` and `WaveformViewInfoContext`. `<WaveformViewOptions waveHeight={80}>` keeps the old height.

The default panel (`<DefaultTrackControls />`) leaves out a slider that does not fit instead of cutting the panel (#1291), by core's `trackSliderMinHeights`, which gives `<daw-editor>` the same limits: the pan slider in a track under 98 px, the volume slider as well in one under 74 px. Children of `<DefaultTrackControls>` count with their own height, so at 100 px a child takes the place of the pan slider. A slider that has the focus, or is being dragged, stays until that ends. A panel composed from the pieces is drawn as it is written.

The clip header is 24 px high, its line included (it was 22): `CLIP_HEADER_HEIGHT` is core's `DEFAULT_CLIP_HEADER_HEIGHT`, and a row with clip headers is 2 px higher, with the waveform at the height it had. On a page with no `box-sizing: border-box` rule the header's line no longer moves the waveform 1 px out of its row.

The default panel looks the same on a page with no `box-sizing: border-box` rule: `SliderWrapper` and `Header` set their own. There the rows with the sliders were wider than the panel, by about 15 px on each side in a 200 px one, and the row with the name by about 2 px, so the slider icons and the L and R touched its edges; the sliders are now 124 px wide, where they were 148.

To make room, `ButtonGroup` and `SliderWrapper` have no bottom margin and take no height from the page's `line-height`. Beside a `<TrackReorderGrip />` the panel keeps 24 px free on both sides (it was 18), less on the left in a column under 148 px, so its sliders are 9 px shorter in a 200 px column. The focus ring of the sliders, the remove button, the track menu's button and the rail's buttons is drawn inside the control (core's `INSET_FOCUS_RING_OFFSET`), where the panel's edge does not cut it; in a track of exactly 98 px the line of the selected track's mark covers 1 px of the pan slider's. A move button under the pointer changes the colour of its arrow, not its fill.
