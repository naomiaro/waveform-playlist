---
'@waveform-playlist/core': minor
---

`DEFAULT_WAVE_HEIGHT`, the height in CSS px of one channel in both editors when the app gives none, is 100 (it was 80): at 80 the default track controls have no room for the pan slider.

`DEFAULT_CLIP_HEADER_HEIGHT` (24): the height in CSS px of a clip's header in both editors, its line included.

Two values and a rule both editors draw their track controls with (#1111, #1291): `MIN_TARGET_SIZE` (24), the smallest side in CSS px of a track control's pointer target (WCAG 2.5.8); `INSET_FOCUS_RING_OFFSET` (-2), where in CSS px a control at the edge of a track's panel draws the browser's focus ring, inside its box; and `trackSliderMinHeights(otherRows)`, which returns the height a track needs for the volume and for the pan slider in its controls (`TrackSliderMinHeights`), given the height of everything else in them, so a track of one height shows the same sliders in both editors.
