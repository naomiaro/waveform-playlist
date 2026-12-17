---
'@dawcore/components': patch
---

A `<daw-spectrogram>` removed and put back in its `<daw-editor>` (what a keyed Lit `repeat` does when it moves an item) registers new canvases with the editor, so a later redraw (a new FFT size or colour map) reaches it again (#1004). Its removal also unregisters its canvases from the editor: once removed, the element could no longer find the editor, so the editor kept the old entries.
