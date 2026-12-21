---
'@dawcore/components': patch
---

`<daw-editor>` keeps what it knows about its clips' peaks files in one internal owner. With it, a clip removed while the arrangement no longer held it (a `<daw-track>` removed from the page after `removeTrack` on the editor's arrangement, or a `<daw-clip>` removed after `removeClip`) no longer leaves its loading preview behind. Before, a clip of the same id that came back drew that stale preview at once, cut at the old zoom, and after a reconnect its peaks file was not fetched again.
