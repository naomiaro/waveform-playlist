---
'@dawcore/spectrogram': patch
'@dawcore/components': patch
---

A spectrogram drawn with one channel is the mono mix (#1281). `<daw-spectrogram>` registers its canvases with the channel count the clip is drawn with, and when that is one (the editor's `mono`, or the clip's audio or its own peaks having one channel) the orchestrator asks the worker for the mixed-down FFT instead of channel 0's alone: `<daw-editor mono>` and a stereo clip with a mono peaks file draw the mix the waveform and the players use. Toggling `mono` registers the canvases again.
