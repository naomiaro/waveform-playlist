---
'@dawcore/components': patch
---

`<daw-editor>`: a `<daw-track>` the page moves and then removes in the same task now leaves the arrangement (#991). Before, the editor took the pair of mutations for a move and kept the track, so `editor.tracks` listed a track with no element.
