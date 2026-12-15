---
'@waveform-playlist/engine': major
---

The clip methods of the arrangement and of `EditorEngine` find a clip by its id alone and take no track id (#1233): `removeClip(clipId, options?)`, `moveClip(clipId, delta)`, `trimClip(clipId, boundary, delta)`, `splitClip(clipId, at)`, `getClipBounds(clipId)` and `constrainTrimDelta(clipId, boundary, delta)`. A clip id is unique across the tracks, so the id finds the clip on whichever track holds it. An id no track holds changes nothing, as an unknown track or clip did before: `moveClip`, `trimClip` and `splitClip` warn (the warning names the clip id), `moveClip` returns 0, `getClipBounds` returns `null` and `constrainTrimDelta` returns 0; `removeClip` changes nothing and announces nothing. `EditorEngine.moveClip` and `trimClip` keep their last `skipAdapter` argument.

`removeClip(clipId, { undoable: false })` takes the clip out of every track of every saved state. Before, it stripped the clip only from the states where it sat in the named track, so a clip moved to another track came back through Undo (on the track it came from) or Redo (on the track it went to); in `<daw-editor>` that was a `<daw-clip>` the page removed after moving it into another `<daw-track>`.
