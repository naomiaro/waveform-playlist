---
'@dawcore/spectrogram': patch
---

`computePaddedFftRange` takes optional `bufferSampleRate` and `contextSampleRate`: when both are given, pixel-derived sample positions are scaled by `bufferSampleRate / contextSampleRate` before they are combined with the clip's buffer-rate offset and duration (#1263). A clip whose buffer is at 44.1 kHz under a 48 kHz context was read at positions stretched by 48000/44100 (about 9%), so its spectrogram drifted against the clip box: a sound was drawn earlier than it plays. `ViewportState` gains the optional `sampleRate` (the rate `samplesPerPixel` is expressed in), `SpectrogramOrchestrator` passes the clip's rate and the viewport's, and the worker's render-chunks message takes an optional `contextSampleRate` so the pixel-to-frame mapping scales into the cached FFT's rate by the same factor. With matching rates, or when a rate is not given, the computed range and the mapping are unchanged.
