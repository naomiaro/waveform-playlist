---
'@dawcore/components': patch
---

The effects of a track stay in its signal when an app answers a change of its arrangement with another one. An app that had subscribed to the arrangement before it gave it to `<daw-editor>`, and answered a change with `setTracks()` and a call such as `engine.zoomIn()`, `engine.seek()` or a choice of a track, lost the effects of every track from the sound until the next change of the tracks, while `trackEffects()` still listed them. So did an answer that brought the selected track back, or dropped it. The React editor did not have this.

A chain whose track the Tone adapter does not hold (its last clip was removed) no longer keeps the effects of the other tracks from being connected again. After a change on which the adapter threw, the chains are connected at once and not at the next change. Giving the editor on the Tone adapter another arrangement in which a track with effects has no clips no longer stops the build of the engine with a `daw-error`, which left the effects of the other tracks out of the sound too.

A selected track that `setTracks()` dropped and that comes back through the arrangement's `addTrack()`, as another track given its id or by a Redo is the engine's selection again, as in the React editor; the engine's `selectedTrackId` stayed `null`.
