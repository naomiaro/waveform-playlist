---
'@waveform-playlist/browser': patch
---

A selected track that is removed, taken away by an undo or given a new id while `WebAudioProvider` is hidden in an `<Activity>` is no longer selected after the reveal, in the provider and in the new engine (#1039), also when it was selected while hidden. A `setTracks()` that drops it while hidden clears the selection too, unless the track is back before the reveal; in a visible provider it still keeps the id.
