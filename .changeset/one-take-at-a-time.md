---
'@dawcore/components': patch
---

`<daw-editor>` records one take at a time (#1050). `editor.startRecording(stream, { trackId })` for another track, while a take is running or still starting, now warns (`A take is running on track "…"; recording on track "…" was not started.`) and starts nothing; the running take is not touched. Before, the second call started a second take that `stopRecording()`, `pauseRecording()` and `resumeRecording()` could not reach on its own: they take no track id and acted on the first take. Stop the running take, then start the next. Recording onto several tracks at once is #471. The README's "Upgrading" section has the entry.
