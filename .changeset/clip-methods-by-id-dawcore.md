---
'@dawcore/components': patch
---

`<daw-editor>`: `removeClip(clipId)` and `updateClip(clipId, partial)` take no track id (#1233). The clip id finds the clip: for `removeClip` its `<daw-clip>` when the page has one (also in another `<daw-track>` than the one that holds the clip after an Undo of a move), else the track of the arrangement played that holds it, else a track still waiting to enter that `addClip()` gave it; for `updateClip` the track of the arrangement played that holds it. An id no track holds changes nothing, with a warning that names the clip id. `isMidiClip()`, public by mistake and undocumented, is internal now. A `<daw-clip>` the page removes after it was moved to another `<daw-track>` no longer comes back through Undo or Redo. Needs `@waveform-playlist/engine` 16.
