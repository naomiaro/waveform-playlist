---
'@waveform-playlist/playout': patch
---

`TonePlayout.removeTrack()` lets the other tracks sound again when the last soloed track is removed. They stayed muted until the next solo or mute change. This is for an app that uses `TonePlayout` itself: the Tone.js adapter, and with it both editors, did this already.
