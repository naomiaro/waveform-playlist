---
'@waveform-playlist/core': minor
---

`startSourceWorker(source)` (`SourceWorker`) starts a worker from the text of its script (#683). Its `blob:` URL is kept until the worker's first message, error or `messageerror`, or `terminate()`, and is no longer revoked straight after `new Worker(url)`: Playwright's WebKit, while a test intercepted requests, failed to start a worker whose URL was revoked that early (likely because it reads the script later; not confirmed). `workerErrorText(event)` describes a worker's `error` or `messageerror` event, and says so when the engine gives no message. The transport's timer and the peaks worker in `@waveform-playlist/worklets` start their workers with it.
