---
'@waveform-playlist/engine': patch
---

An engine that attaches to an arrangement no longer splits a clip that two states share (#996). When the current tracks and an undo or redo state held one clip in two track objects (the track before and after another clip was added to it), an engine with another ppqn, or the first engine of an arrangement edited without one, gave each state its own copy of the clip with the new tick. The history compares clips by identity, so `removeClip(…, { undoable: false })`, and an `addClip` over an older clip of the same id, could then leave a redo or undo step that changes nothing (`canRedo` or `canUndo` stayed `true`). The clip is now converted once and stays one object in every state.
