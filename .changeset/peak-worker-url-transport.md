---
'@dawcore/transport': patch
---

The timer's worker is started with core's `startSourceWorker` (#683), which revokes its `blob:` URL at the first tick, an error or `dispose()`, as the peak workers do. The warning when the timer's worker fails names the error with core's `workerErrorText`: an error event with no message now reads `worker error: no message (its script may not have loaded)` inside `Timer: could not run a Worker ticker (…)`, where it was `worker error: [object Event]` (a worker whose script does not load fires a plain `Event`, with no `message`, in our Chromium and WebKit runs). The timer still falls back to `setTimeout`.
