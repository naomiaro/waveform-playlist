---
'@dawcore/components': patch
---

`<daw-editor>`'s `undo()`, `redo()`, `canUndo` and `canRedo` work on the arrangement's history with or without an engine, as React's Undo does (#1243). Before the first `adapter` is set, and after the editor is removed and put back until a new one is set, `undo()` and `redo()` used to warn `engine not ready, call ignored` and do nothing, and `canUndo` / `canRedo` were `false` while `editor.arrangement.canUndo` could be `true`.
