---
'@dawcore/components': patch
---

A take is no longer lost when the tail of a clip it splits would get an id that a clip of the arrangement already holds (#1119). The tail, kept or dropped, now gets the next free id (`<id>-carve-<units>-2`, …), and that is the id named in `removedClips` and in a dropped tail's `daw-clip-error`. Before, the editor fired `daw-recording-error` ("the take could not be saved…"). Needs `@waveform-playlist/core` 14.0.0-next.20 or later (the peer floor is raised).
