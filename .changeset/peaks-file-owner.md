---
'@dawcore/components': patch
---

`<daw-editor>` keeps what it knows about its clips' peaks files in one internal owner. With it, a clip removed while the arrangement no longer held it (a `<daw-track>` removed from the page after `removeTrack` on the editor's arrangement, or a `<daw-clip>` removed after `removeClip`) no longer leaves its loading preview behind. Before, a clip of the same id that came back was drawn from that stale preview (cut at the old zoom, with one row) until its peaks file arrived again, and when that fetch was cut off by a disconnect, a reconnect did not ask for the file again.

`editor.arrangement` refuses an arrangement that holds a track id or a clip id the editor's own arrangement holds, or one of its `<daw-track>` and `<daw-clip>` elements declares (a `<daw-track>` still waiting for an adapter, or one the own arrangement let go of while it is still in the page, included): it throws an `Error` that names the id, and the editor keeps playing the arrangement it had (no `daw-arrangement-change`). A copy made straight from `editor.arrangement.getTracks()` is such an arrangement; hand in a copy with new ids instead (COMPONENTS.md, "The Arrangement"). Before, it was accepted, and a page removal, `removeTrack()` and `removeClip()` each had rules for which of the two arrangements they acted on.
