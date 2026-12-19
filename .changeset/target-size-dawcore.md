---
'@dawcore/components': patch
---

The track controls are pointer targets of at least 24 × 24 CSS px (#1111, WCAG 2.5.8), in the strip and on their own: `<daw-mute-button>`, `<daw-solo-button>` and `<daw-move-track-button>` are 24 px high (they were 18), `<daw-remove-track-button>` and `<daw-track-grip>` 24 × 24 px (12 × 14 and 12 × 12), and `<daw-volume-slider>` and `<daw-pan-slider>` 24 px high (the range was 20) and at least 24 px wide. The glyphs and the slider's line and thumb are drawn at the size they had.

`wave-height` is 100 by default (it was 80) on `<daw-editor>` and `<daw-player>`, and on `<daw-waveform>`, `<daw-piano-roll>` and `<daw-spectrogram>` used on their own. `wave-height="80"` keeps the old height.

`clip-header-height` is 24 by default (it was 20), so a row with `clip-headers` is 4 px higher, with the waveform at the height it had; and the header is drawn at the height the attribute gives, its line included, where it was 21 px whatever the attribute said.

`<daw-track-controls>` is four rows of 24 px with no padding above or below. It hides the pan slider in an editor row under 98 px (it was 89 px or less) and the volume slider in one under 74 px (as before), so a row of 90 to 97 px no longer shows the pan slider; React's default panel has the same limits (#1291). A `<daw-track-controls>` in a page's own controls row keeps a 1 px border and needs 99 and 75 px, unless it has `border-bottom: 0`. A slider that has the focus stays until the focus leaves it, where hiding it dropped the focus to the page's `<body>`, and one being dragged stays until the release. In WebKit a render of the editor no longer ends a slider drag, or scrolls the strip to a focused slider that its row cuts, which lost the next press on Mute. The focus ring of the sliders, the grip and the remove button is drawn inside the control, where the row's edge does not cut it; the grip's and the remove button's is above the line of the selected track's mark, and `CanvasText` in forced colours, where the browser's has the mark's colour. In a row of exactly 98 px the mark's bottom line covers 1 px of the pan slider's ring. In a `<daw-track-controls>` the page places itself the two stay in the strip's own layer, so they do not rise above an element of the page that covers it.

The peer range on `@waveform-playlist/core` is now `>=15.0.0-next.14 <16.0.0-0`, the first core with `MIN_TARGET_SIZE`, `INSET_FOCUS_RING_OFFSET`, `trackSliderMinHeights` and `DEFAULT_CLIP_HEADER_HEIGHT`.
