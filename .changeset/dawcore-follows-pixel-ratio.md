---
'@dawcore/components': patch
---

The canvas elements follow a change of the device pixel ratio (a browser zoom, a window moved to another screen). `<daw-waveform>`, `<daw-ruler>`, `<daw-grid>`, `<daw-piano-roll>` and `<daw-spectrogram>` read `devicePixelRatio` when they rendered and kept the canvas size of the old ratio after a change, until something else made them render again. They now re-render at the new ratio and draw again, and `<daw-editor>` gives the spectrogram renderer the new ratio. One page-wide `matchMedia` listener serves every element.

`<daw-waveform>`'s incremental redraw during a recording no longer leaves faint lines at a fractional ratio (1.25, 1.5): it clears whole device pixels and draws again every bar that reaches into them. In our runs (headless Chromium) the waveform drawn while recording, with square bars of a whole-pixel width, matched a full draw of the same peaks to within one alpha step (up to 96 before); rounded bars came closer (mostly within 47, with isolated pixels up to 191 for 1 px bars, against up to 75 in thousands of pixels before).
