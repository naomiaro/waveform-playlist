---
'@waveform-playlist/engine': patch
---

A transaction whose edits cancel out pushes no undo step (#1242). `commitTransaction()` compared the state the transaction began from with the current one by track object, so edits that brought a track or a clip back to its old fields as a new object (a clip added and removed, a track renamed and renamed back, a clip moved out and back) pushed an undo step that changed nothing, and cleared the redo steps. The commit now compares the tracks and their clips by their fields: such a transaction pushes no step and leaves the undo and redo steps as they were. A clip removed with `{ undoable: false }` after such an edit no longer leaves a step that changes nothing either.
