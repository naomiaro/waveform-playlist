---
'@waveform-playlist/core': patch
'@waveform-playlist/browser': patch
'@dawcore/components': patch
---

A note of a MIDI clip is drawn on its own pixel of the timeline, whatever clip holds it. Splitting a clip could move the notes of the second half by up to a pixel.

In `<daw-editor>`, a clip held in a move or a trim is drawn on the pixels it gets at the drop. It could be one off.
