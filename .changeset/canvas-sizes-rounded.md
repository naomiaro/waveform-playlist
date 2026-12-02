---
'@dawcore/components': patch
'@dawcore/spectrogram': patch
---

Canvas sizes are rounded to whole device pixels at a fractional device pixel ratio. `<daw-waveform>`, `<daw-ruler>`, `<daw-grid>`, `<daw-piano-roll>`, `<daw-spectrogram>` and the spectrogram worker wrote `css size × devicePixelRatio` to the canvas, and a fraction was truncated (1001 × 1.5 = 1501.5 became 1501). `<daw-piano-roll>` now takes a chunk's CSS width from the layout instead of `canvas.width / devicePixelRatio`, so a rounded-up canvas no longer reaches past the end of the clip.
