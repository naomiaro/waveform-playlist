---
'@dawcore/components': patch
---

`editor.loadFiles()` (and a file drop) settles when a dropped file's track leaves the arrangement before its audio has loaded (an Undo, an `abortTransaction()`, `editor.removeTrack()`): it never did (#997). The file is listed in `failed`, with `daw-files-load-error`; the undo history keeps its track, so a Redo brings it back and it loads. `editor.addClip()` on a track still waiting to enter rejects when the `signal` of that track's `addTrack()` is aborted; it never settled.
