---
'@waveform-playlist/browser': patch
---

A play the engine refuses ends cleanly, and the providers refuse times that are not numbers (#870, #954).

- `WebAudioProvider`: a selection made during playback whose restart the engine refuses, like a refused play or restart already did, sets `isPlaying` back to false, puts the cursor where the play would have started and leaves no annotation playing, with a console warning. Before, `setSelection` threw and the provider kept saying it was playing.
- `play()` from a time that is not a finite number, or to a NaN end, plays nothing, under both providers.
- `MediaElementProvider`: `seekTo` and `setPlaybackRate` ignore a value that does not convert to a number (`undefined` from plain JavaScript), as they ignored NaN. A `playbackRate` prop that is not a finite number above 0 plays at 1, with one console warning; not given (`undefined`, `null`) is 1 with no warning.
