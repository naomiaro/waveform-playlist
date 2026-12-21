---
'@dawcore/spectrogram': patch
'@dawcore/components': patch
---

`<daw-editor>` draws a clip with the channels core's `drawnChannelCount` gives, as the React editor does (#1281): one when the editor is `mono`, or when the clip's audio or its own peaks file has one channel; else its audio's, and for a clip still loading its peaks file's. A peaks file counts at any sample rate (a file at another rate than the context is still not drawn), whether it arrives before the clip's audio or after it. That count, not the peaks the editor holds at the moment, gives the rows of the clip's waveform and spectrogram, so a stereo clip whose peaks are still being made draws two rows, not one. Mono audio with a stereo peaks file draws one row, the mix of the file's channels, and stereo audio with a mono peaks file one row, as the React editor does. A track is as tall as its clip drawn with the most channels, or as the take being recorded into it when that has more (one under `mono`, whose preview then draws the mix of the take's channels, as the finished take does), as in the React editor (it was as tall as the first of its clips whose peaks had arrived).

A spectrogram drawn with one channel is the mono mix. `<daw-spectrogram>` registers its canvases with `mono` set when the clip is drawn with one channel, and the orchestrator (`CanvasRegistration.mono`) then asks the worker for the mixed-down FFT instead of channel 0's alone: `<daw-editor mono>` and a stereo clip with a mono peaks file draw the mix the waveform draws, as the React editor does. Toggling `mono` registers the canvases again.

The `.dat` preview of a clip still loading is cut again when the zoom or `mono` changes, as a loaded clip's peaks are.

The peer range on `@waveform-playlist/core` is now `>=15.0.0-next.17 <16.0.0-0`, the first core with `mixPeaksToMono`.
