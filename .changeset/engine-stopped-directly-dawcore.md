---
'@dawcore/components': patch
---

`<daw-editor>` follows a page that stops, pauses or plays the engine itself (`editor.engine`), as the React editor does (#1297):

- `editor.engine.stop()` after a pause stops the editor: `isPaused` is `false`. Before, it stayed `true`.
- `editor.engine.pause()` during a play pauses the editor, as `editor.pause()` does: one `daw-pause`, `isPaused` is `true`, the playhead stops, the transport buttons follow, and the next Play carries on a play of an annotation to its end. Before, only `isPlaying` changed: no event was sent, the playhead went on being drawn and the buttons still said playing.
- `editor.engine.play()` plays the editor, as `editor.play()` from there does, also after a pause: `daw-play` is sent and the playhead moves. Before, only `isPlaying` changed.

A `daw-stop` listener reads `isPlaying` as `false` also when the engine stopped by itself (the end of a play with an end). Before, it still read `true` there.
