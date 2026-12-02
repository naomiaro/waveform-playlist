---
'@dawcore/components': patch
'@dawcore/spectrogram': patch
---

Canvas sizes are rounded to whole device pixels at a fractional device pixel ratio. `<daw-waveform>`, `<daw-ruler>`, `<daw-grid>`, `<daw-piano-roll>`, `<daw-spectrogram>` and the spectrogram worker wrote `css size × devicePixelRatio` to the canvas, and a fraction was truncated (a 101 px track at 1.5 is 151.5 device pixels; the last chunk of a 1001 px clip, 1 px wide, is 1.5). Each drawing is scaled to fill its rounded canvas, so the last column and row are not left half drawn. `<daw-piano-roll>` now takes a chunk's CSS width from the layout instead of `canvas.width / devicePixelRatio`, so a rounded-up canvas no longer reaches past the end of the clip.
