---
'@waveform-playlist/browser': patch
---

A play the engine refuses ends cleanly, and the providers refuse times that are not numbers (#870, #954).

- `WebAudioProvider`: a play or restart the engine refuses (a play, a seek or an annotation click while playing, and now a selection made during playback, continuous play switched on during playback other than selection playback, and a play resumed on an engine rebuilt under it) sets `isPlaying` back to false, puts the cursor where the refused play would have started and leaves no annotation playing, with a console warning. The same when the engine's stop before such a restart throws (an adapter whose stop or seek fails); before, that left the engine's own stops unnoticed until the next restart or play, and for a play, a seek, an annotation click or a selection also left the provider saying it was playing. Before, `setSelection` threw and the provider kept saying it was playing; the other refusals left the cursor state where it was; and a resumed play whose rebuilt engine failed to start its audio stayed queued, so the next rebuild started playback with no Play pressed.
- `play()` from a time that is not a finite number, or to a NaN end, plays nothing, under both providers.
- `MediaElementProvider`: `seekTo` and `setPlaybackRate` ignore a value that does not convert to a number (`undefined` from plain JavaScript), as they ignored NaN. A `playbackRate` prop that is not a finite number above 0 plays at 1, with one console warning; not given (`undefined`, `null`) is 1 with no warning.
