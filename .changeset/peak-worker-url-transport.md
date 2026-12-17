---
'@dawcore/transport': patch
---

The timer's worker is started with core's `startSourceWorker` (#683), which revokes its `blob:` URL at the first tick, an error or `dispose()`, as the peak workers do. Nothing a page sees changes.
