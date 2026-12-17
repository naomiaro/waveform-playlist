---
'@dawcore/components': patch
---

`<daw-editor>`: an editor inside another `<daw-editor>` (a descendant of it, or in a shadow root inside it) is now ignored, with a warning (#1226). It builds no engine, also with an `adapter` set (`ready()` rejects), registers none of its children and observes none, as an editor out of the page (`removeTrack()` and `removeClip()` act at once, with no `daw-track-removed`); moved out of the other editor (also with `moveBefore()`), it works again. The other editor no longer takes the nested editor's `<daw-track>` and `<daw-annotation-track>` children: before, both editors listed and played the same tracks. A `<daw-track>` or `<daw-clip>` the page moves from an editor into a nested one now leaves the editor, which kept it before.
