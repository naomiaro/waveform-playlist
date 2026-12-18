---
'@waveform-playlist/spectrogram': patch
---

`computeChunkSampleRange` takes optional `bufferSampleRate` and `contextSampleRate` and forwards them to `computePaddedFftRange` (#1263). `SpectrogramProvider` passes each clip's buffer rate and the provider rate (`useAudioSettings().sampleRate`) when it computes a chunk range, and passes the provider rate with its render-chunks calls so the worker maps pixels to frames in the buffer's rate.
