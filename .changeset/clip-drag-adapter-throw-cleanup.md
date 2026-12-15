---
'@dawcore/components': patch
'@waveform-playlist/browser': patch
---

`<daw-editor>`: a clip move or trim whose playout adapter throws on release no longer leaves the drag's timeline listeners attached. Before, the next click on the timeline did nothing (its seek was lost), and a following clip drag had its pointer moves handled twice. The same holds when the revert of a cancelled drag (pointercancel, Escape, the editor's disconnect) throws. The error itself is still not reported as `daw-error` (#1224).

React editor: a clip trim whose `arrangement.trimClip` throws on release (a playout adapter that fails, for example) no longer leaves the trim preview drawn. Before, the clip was drawn at the previewed size until the next drag; now it is drawn as the arrangement has it.
