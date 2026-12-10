---
'@waveform-playlist/recording': patch
---

`useIntegratedRecording` no longer loses a take when the tail of a clip it splits would get an id that a clip of the arrangement already holds (#1119). The tail now gets the next free id (`<id>-carve-<units>-2`, …), which is also the id named in the change's `removedClips` for a dropped tail. Before, the hook's `error` said the take could not be saved.
