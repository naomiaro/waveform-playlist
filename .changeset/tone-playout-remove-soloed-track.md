---
'@waveform-playlist/playout': patch
---

`TonePlayout.removeTrack()` lets the other tracks sound again when the last soloed track is removed. They stayed muted until the next solo or mute change. This is for an app that uses `TonePlayout` itself: the Tone.js adapter, and with it both editors, did this already.

On the Tone.js adapter:

- A soloed track with nothing to play, after its last clip was removed for example, keeps the other tracks silent, as on the native adapter. They sounded while its Solo was still on. `TonePlayout.setSolo()` counts an id it has no track for.
- After a change of SoundFont during playback, a track is muted before it goes on, and not just after.
