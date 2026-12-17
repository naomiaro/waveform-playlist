---
'@waveform-playlist/worklets': minor
---

The peaks worker of both editors is here (#683): `createWaveformDataWorker()` (`WaveformDataWorker`, `WaveformDataRequest`) answers with the waveform-data binary at one scale, off the main thread; `MAX_PEAK_GENERATION_ATTEMPTS` (3) and `peakGenerationFailureText(attempts, err)` are how often the editors ask for one audio buffer's peaks and their warning for a failed request. The worker starts with core's `startSourceWorker`, which keeps its `blob:` URL until the worker answers, so `@waveform-playlist/core` is now a dependency of this package. It rejects what runs on an `error` or a `messageerror`. The worker is in its own module: a bundle that imports only the worklet loaders does not carry its script.
