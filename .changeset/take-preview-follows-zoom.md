---
'@waveform-playlist/engine': minor
'@waveform-playlist/browser': patch
'@waveform-playlist/recording': patch
---

React: the live preview of a take follows the zoom, as in `<daw-editor>`. After a zoom its box had the new width and its waveform the old one, so it filled half of the box or was cut off at its end. The peaks are cut again from the recorded audio, once per zoom, as fine as the new zoom needs. The `samplesPerPixel` option of `useIntegratedRecording` counts only while no provider plays the arrangement.

Engine: `attachPlayback()` also takes the zoom of the editor's view, and `playbackSamplesPerPixel(arrangement)` is exported for the capture.
