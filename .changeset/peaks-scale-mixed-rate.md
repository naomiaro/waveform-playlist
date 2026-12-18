---
'@waveform-playlist/core': minor
'@dawcore/components': patch
'@waveform-playlist/browser': patch
---

`peaksScaleAtZoom(samplesPerPixel, viewRate, peaksRate)` and `finestZoomOfPeaks(peaksScale, viewRate, peaksRate)` (core): the scale to cut a clip's peaks at when its audio is at another sample rate than the view, and the finest zoom such peaks can be drawn at (#1263).

`<daw-editor>`: the waveform of a clip whose `AudioBuffer` is at another rate than the adapter's `AudioContext` fills the clip's box, under the time it plays at, as in the React editor. Before, a 44.1 kHz buffer in a 48 kHz context was drawn about 8% short. Its spectrogram is as wide as the box too, and a new adapter at another rate has the waveforms cut again. The peer range on `@waveform-playlist/core` is now `>=15.0.0-next.8 <16.0.0-0`, the first core with the two functions.

`WebAudioProvider` cuts its peaks with the same function; what it draws is unchanged.
