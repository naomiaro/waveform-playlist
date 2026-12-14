---
'@dawcore/components': patch
---

`<daw-editor>`: a `<daw-track>` now leaves the arrangement in three cases where the editor kept its track (#991): the page moves it and then removes it in the same task, moves it and then moves it out of the editor, or removes a wrapper element that holds it and takes it out of that wrapper in the same task. Before, `editor.tracks` listed a track with no element and `daw-track-removed` did not fire. An `editor.removeTrack()` right after a move, in the same task, was lost the same way; it now removes the track as one undo step.
