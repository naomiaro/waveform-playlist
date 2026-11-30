---
'@waveform-playlist/core': patch
'@waveform-playlist/engine': patch
---

Stop waiting for an audio source when a mixer change or the end of a mixer gesture drops the last history state that referenced it.

Restart the load if an abort listener makes the source wanted again. `createSourceLoader`'s `provide` no longer keeps a source that the aborted load's listener dropped.
