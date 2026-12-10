---
'@waveform-playlist/recording': patch
---

`useIntegratedRecording` no longer gives the tail of a clip a take splits an id that a clip of the arrangement already holds (#1119); the tail gets the next free id (`<id>-carve-<units>-2`, …), which is also the id in the change's `removedClips` for a dropped tail. Before, when the id was held on the same track, or by a kept tail's clip on another track, the take was lost and the hook's `error` said "Recording completed but the take could not be saved on track …"; when a dropped tail's id was held on another track, the take was saved but the change's `removedClips` named that other track's live clip. The hook adds the take with core's `withTake`, the function `<daw-editor>` uses.
