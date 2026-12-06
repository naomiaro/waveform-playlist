---
'@waveform-playlist/browser': patch
---

Two `<AudioPosition />` readouts under one provider both follow playback. They registered their frame callback under the same id, so the second replaced the first, which stood still while playing.

A custom `renderPlayhead` (now of `<WaveformPlayhead>`) is called less often: no longer on every timeline change, track selection or reorder drag-over when the component that renders the view did not itself re-render. The label function of the annotation boxes (now `getLabel` of `<WaveformAnnotationBoxes>`) is likewise called only when the row of annotation boxes renders, not on every render of the view.
