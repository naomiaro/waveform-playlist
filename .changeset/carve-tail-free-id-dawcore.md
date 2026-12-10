---
'@dawcore/components': patch
---

A take whose punch-in splits a clip no longer gives the clip's tail an id that a clip of the arrangement already holds (#1119); the tail, kept or dropped, gets the next free id (`<id>-carve-<units>-2`, …), and that is the id in the change's `removedClips` and in a dropped tail's `daw-clip-error`. Before, when the id was held on the same track, or by a kept tail's clip on another track, the take was lost with `daw-recording-error` ("Recording completed but the take could not be saved on track …"); when a dropped tail's id was held on another track, the take was saved but `daw-clip-error` named that other track's live clip as removed. The editor adds a take with core's `withTake`, the function React's recording hook uses. Needs `@waveform-playlist/core` 14.0.0-next.20 or later (the peer floor is raised).
