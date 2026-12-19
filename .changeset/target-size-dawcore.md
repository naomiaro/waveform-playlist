---
'@dawcore/components': patch
---

The track controls are pointer targets of at least 24 × 24 CSS px (#1111, WCAG 2.5.8), in the strip and on their own: `<daw-mute-button>`, `<daw-solo-button>` and `<daw-move-track-button>` are 24 px high (they were 18), `<daw-remove-track-button>` and `<daw-track-grip>` 24 × 24 px (12 × 14 and 12 × 12), and `<daw-volume-slider>` and `<daw-pan-slider>` 24 px high (the range was 20) and at least 24 px wide. The glyphs and the slider's line and thumb are drawn at the size they had.

`wave-height` is 100 by default (it was 80) on `<daw-editor>` and `<daw-player>`, and on `<daw-waveform>`, `<daw-piano-roll>` and `<daw-spectrogram>` used on their own. `wave-height="80"` keeps the old height.

`clip-header-height` is 24 by default (it was 20), so a row with `clip-headers` is 4 px higher, with the waveform at the height it had; and the header is drawn at the height the attribute gives, its line included, where it was 21 px whatever the attribute said.

`<daw-track-controls>` is four rows of 24 px with no padding above or below. It hides the pan slider in an editor row under 97 px (it was 89 px or less) and the volume slider in one under 73 px (it was 73 px or less), so a row of 90 to 96 px no longer shows the pan slider; React's default panel follows the same rule (#1291). A slider that has the focus stays until the focus leaves it, where hiding it dropped the focus to the page's `<body>`. The focus ring of the sliders, the grip and the remove button is drawn inside the control, where the row's edge does not cut it.

The peer range on `@waveform-playlist/core` is now `>=15.0.0-next.11 <16.0.0-0`, the first core with `MIN_TARGET_SIZE`, `INSET_FOCUS_RING_OFFSET`, `trackSliderMinHeights` and `DEFAULT_CLIP_HEADER_HEIGHT`.
