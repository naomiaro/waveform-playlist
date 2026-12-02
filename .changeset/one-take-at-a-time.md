---
'@dawcore/components': patch
---

`<daw-editor>` records one take at a time (#1050). `editor.startRecording(stream, { trackId })` for another track, while a take is running or still starting, now warns (`A take is running on track "…"; recording on track "…" was not started. …`) and starts nothing; the running take is not touched. The refusal is a console warning only (no event; `editor.isRecording` tells a page beforehand). Before, the second call started a second take that `stopRecording()`, `pauseRecording()` and `resumeRecording()` could not reach on its own: they take no track id and acted on the first take. Start the next take after `await editor.stopRecording()`. A start refused this way while a take runs no longer reaches the MIDI-track check either, whose `daw-recording-error` reset the transport buttons under a running take. Recording onto several tracks at once is #471. The README's "Upgrading" section has the entry.
