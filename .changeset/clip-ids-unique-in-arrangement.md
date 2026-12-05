---
'@waveform-playlist/engine': major
'@dawcore/components': patch
---

Clip ids are unique across the arrangement, not only within a track. `setTracks()`, `addTrack()`, `updateTrack()` and `addClip()` throw, before changing anything, for a clip whose id another track holds (`[waveform-playlist] Track "…" has clip id "…", which track "…" already holds. Clip ids must be unique in an arrangement.`). Before, two tracks could hold a clip of one id, and the React editor's peaks cache, keyed by clip id, recomputed both clips' peaks on every derive. A `<daw-clip>` moved to another `<daw-track>` now leaves its track before it enters the other, so its clip keeps its id; a move that would overlap a clip, or that the target track's kind refuses, is still refused with nothing changed, also inside an app's open transaction (#1034). A clip that `addTrack()` or `addClip()` adds without an undo step takes its id out of every other track in the undo and redo states, so no undo or redo puts one clip id on two tracks. The engine exports `assertNoOverlappingClips()` and `assertClipsOfTrackKind()`, the arrangement's own checks of a track.
