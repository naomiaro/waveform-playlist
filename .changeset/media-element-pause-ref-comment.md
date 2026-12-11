---
'@waveform-playlist/ui-components': patch
---

A source comment in `Playhead` said only `WebAudioProvider` updates `visualTimeRef` on pause; `MediaElementProvider` does too, since its `pause()` writes `currentTimeRef` (the write came with #1080; #790). No change in behaviour.
