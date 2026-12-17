---
'@dawcore/components': patch
---

The peak worker keeps its `blob:` URL until it has answered (core's `startSourceWorker`, #683): in Playwright's WebKit, a test that intercepts requests now gets its waveforms. A failed peak request is warned once, as `[dawcore] Clip <id>: Worker peak generation failed: …` (it was three warnings: "Peaks worker crashed", "Peak generation via worker failed" and "Failed to generate peaks for clip"), and after three failed requests for one audio buffer the editor stops asking and says it gives up, as the React editor does; before, each track that loaded asked again for every clip still without peaks. The warning when the page refuses the worker is gone: the request's warning carries the hint about `worker-src blob:`. `@waveform-playlist/core` is needed at 14.1.0-next.3 or later.
