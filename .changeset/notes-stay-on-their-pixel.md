---
'@waveform-playlist/core': patch
'@waveform-playlist/browser': patch
'@dawcore/components': patch
---

A note of a MIDI clip is drawn on its own pixel of the timeline, whatever clip holds it. Splitting a clip could move the notes of the second half by up to a pixel.
