---
'@waveform-playlist/core': minor
'@dawcore/components': patch
'@waveform-playlist/browser': patch
'@waveform-playlist/spectrogram': patch
---

`peaksScaleAtZoom(samplesPerPixel, viewRate, peaksRate)` and `finestZoomOfPeaks(peaksScale, viewRate, peaksRate)` (core): the scale to cut a clip's peaks at when its audio is at another sample rate than the view, and the finest zoom such peaks can be drawn at (#1263).

`<daw-editor>`: the waveform of a clip whose `AudioBuffer` is at another rate than the adapter's `AudioContext` fills the clip's box, under the time it plays at, as in the React editor (to a whole number of samples per peak, so up to 0.4% off at the finest zoom). Before, a 44.1 kHz buffer in a 48 kHz context was drawn about 8% short. Its spectrogram is as wide as the box too, and a new adapter at another rate has the waveforms cut again. The peer range on `@waveform-playlist/core` is now `>=15.0.0-next.8 <16.0.0-0`, the first core with the two functions.

`WebAudioProvider`: a clip whose buffer is at a lower rate than the context (44.1 kHz in 48 kHz) is drawn at the finest zoom level too. Before, its waveform was empty there, because the peaks were made too coarse for it. Peaks are also made again when the zoom levels or the rate change so that finer ones are needed, and for a clip whose peaks file is too coarse for the finest zoom level (a 44.1 kHz file at 256 samples per pixel in a 48 kHz context): that zoom draws from the decoded audio. Before, it drew nothing.

`drawnChannelCount(channels)` and its type `DrawnChannels` (core): how many channels a clip is drawn with. In the React editor a clip with a mono peaks file of stereo audio has one channel at every zoom, and its spectrogram is of the mono mix. Before, the spectrogram showed the left channel only. A clip that is still loading keeps the channels of its stereo peaks file at a zoom finer than the file holds.
