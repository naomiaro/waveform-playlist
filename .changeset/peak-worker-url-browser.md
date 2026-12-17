---
'@waveform-playlist/browser': patch
---

The peak worker keeps its `blob:` URL until it has answered (core's `startSourceWorker`, #683): in Playwright's WebKit, a test that intercepts requests now gets its waveforms. The worker is core's `createWaveformDataWorker`, the one `<daw-editor>` uses. The separate warning when the page refuses the worker is gone: each failed request's warning (`Worker peak generation failed: …`) carries the hint about `worker-src blob:`.
