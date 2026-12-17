---
'@waveform-playlist/core': minor
---

The peaks worker of both editors is in core (#683): `createWaveformDataWorker()` (`WaveformDataWorker`, `WaveformDataRequest`) answers with the waveform-data binary, and `startSourceWorker(source)` (`SourceWorker`) starts a worker from the text of its script. Its `blob:` URL is kept until the worker's first message, error or `terminate()`, and is no longer revoked straight after `new Worker(url)`: an engine that fetches the script later (Playwright's WebKit while a test routes requests) failed to start it, and the clips drew no waveform. `workerErrorText(event)` describes a worker's error event, and says so when the engine gives no message. `MAX_PEAK_GENERATION_ATTEMPTS` (3) and `peakGenerationFailureText(attempts, err)`: how often both editors ask for one audio buffer's peaks, and the warning for a failed request.
