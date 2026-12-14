---
'@dawcore/components': patch
---

`<daw-editor>`: a `<daw-track>` that left the editor now always takes its track out of the arrangement (#991). The editor kept the track when the page moved the element and then removed it, or moved it out of the editor, in the same task, and when the page removed (or moved out of the editor) a wrapper element holding it and took the track out of that wrapper in the same task. `editor.tracks` then listed a track with no element and `daw-track-removed` did not fire. An `editor.removeTrack()` in such a task (right after a move, or after the wrapper left) was lost the same way; it now removes the track as one undo step.

The same for a `<daw-annotation-track>`: one taken out of a wrapper element the page removed (or moved out of the editor) in the same task now loses its lane, which it kept before (#991).

A `<daw-track>` or `<daw-annotation-track>` outside the editor's light DOM (in a shadow root inside the editor, or slotted into it) is now ignored, with a warning: these elements declare a track only in the editor's light DOM (#978). Before, such a track entered (an annotation track's lane was drawn), but removing its element did not take it out.
