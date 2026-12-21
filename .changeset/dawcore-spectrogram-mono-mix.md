---
'@dawcore/spectrogram': patch
'@dawcore/components': patch
---

`<daw-editor>` draws a clip with the channels core's `drawnChannelCount` gives, as the React editor does (#1281): one when the editor is `mono`, or when the clip's audio or its own peaks file has one channel; else its audio's. That count, not the peaks the editor holds at the moment, gives the rows of the clip's waveform and spectrogram, so a stereo clip whose peaks are still being made draws two rows, not one. Mono audio with a stereo peaks file draws one row, the mix of the file's channels, as the React editor does. A track is as tall as its clip drawn with the most channels, or as the take being recorded into it when that has more, as in the React editor (it was as tall as its first clip).

A spectrogram drawn with one channel is the mono mix. `<daw-spectrogram>` registers its canvases with `mono` set when the clip is drawn with one channel, and the orchestrator (`CanvasRegistration.mono`) then asks the worker for the mixed-down FFT instead of channel 0's alone: `<daw-editor mono>` and a stereo clip with a mono peaks file draw the mix the waveform draws, as the React editor does. Toggling `mono` registers the canvases again.

The `.dat` preview of a clip still loading is cut again when the zoom or `mono` changes, as a loaded clip's peaks are.
