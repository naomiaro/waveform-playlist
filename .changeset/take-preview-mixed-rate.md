---
'@waveform-playlist/core': minor
'@waveform-playlist/recording': patch
'@dawcore/components': patch
---

The live preview of a take fills its box, and its waveform stays in place when the clip replaces it, also when the take is recorded at another sample rate than the view's: in the React editor with an adapter on a context of its own, in `<daw-editor>` when an adapter of another rate is set during the take. The waveform was drawn at the take's rate: 9% too wide for a take at 48000 Hz in a view at 44100 Hz, 8% too narrow the other way round. Core's new `fitTakePeaks(peaks, take)` fits the peaks for both.

`<daw-editor>`: a zoom during a take draws the whole preview at the new zoom; the part recorded before kept the old one.
