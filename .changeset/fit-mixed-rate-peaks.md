---
'@waveform-playlist/core': minor
'@waveform-playlist/browser': patch
'@dawcore/components': patch
---

In the React editor and `<daw-editor>`, the waveform of a clip whose audio is at another sample rate than the view fits the clip's box throughout the clip (#1279). Previously the difference between a whole peak and a pixel accumulated along the waveform, so a sound near the end of a long clip could appear seconds away from the time it played.

At different rates, both editors cut the peaks at the nearest finer whole scale, at least 1 (core's new `peaksScaleAtZoom`). They then use the new `fitPeaksToWidth(peaks, width)` to take the minimum and maximum of the peaks overlapping each pixel, channel by channel. The `@dawcore/components` peer range on `@waveform-playlist/core` is now `>=15.0.0-next.18 <16.0.0-0` for that function.
