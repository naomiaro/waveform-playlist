---
'@dawcore/components': patch
---

`editor.loadFiles()` (and a file drop) settles when a file's track leaves the arrangement before its audio has loaded (an Undo, an `abortTransaction()`, `editor.removeTrack()`): it did not settle while the track was out (#997). The file is listed in `failed`, with `daw-files-load-error`. After an Undo a Redo brings the track back, after a removal an Undo does: its audio loads and `daw-track-ready` fires. After an `abortTransaction()` it is gone. A file whose track a Redo brought back was listed in `loaded`; it is now in `failed`, also when the Undo and the Redo are in one task.

`daw-files-load-error` fires for each failed file as soon as its own result is known, no longer after the files before it; `loaded` and `failed` are in the order the files were given. An abort of the call's `signal` from a listener of the last file's event now rejects the call and removes every track it added, as one from an earlier file's event did; the call resolved and the loaded tracks stayed.

`editor.addClip()` on a track still waiting to enter rejects when that track does not enter after all (the `signal` of its `addTrack()` aborted, the editor removed from the document or moved in it, the engine not built, the track refused), with the same reason as the `addTrack()`; it never settled.
