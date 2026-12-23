---
'@waveform-playlist/browser': patch
'@dawcore/components': patch
---

`splitClipAtPlayhead()`, `editor.splitAtPlayhead()` and the S shortcut split where the playhead is drawn and heard. Before, a split during playback was where the engine's own position was, about 0.1 s ahead with the Tone.js adapter.

`WebAudioProvider`: when the adapter refuses a change of the running play and its `stop()` throws too, the provider stops it again, as `<daw-editor>` does. Before, the transport showed stopped while the adapter could play on.
