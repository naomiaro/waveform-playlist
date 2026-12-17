---
'@dawcore/components': patch
---

A `<daw-spectrogram>` removed and put back in its `<daw-editor>` (what a keyed Lit `repeat` does when it moves an item) registers new canvases with the editor, so a later redraw (a new FFT size or colour map) reaches it again (#1004). Its removal also unregisters its canvases from the editor: once removed, the element could no longer find the editor, so the editor kept the old entries. Removed before its canvases were registered, it registers them when put back, also when the frame that would have registered them fired while it was out of the page (that frame printed a wrong "could not find host <daw-editor>" warning and nothing registered afterwards) or its canvases were made again meanwhile (a new length, height or zoom). Two updates before its first frame no longer log `transferControlToOffscreen failed`.
