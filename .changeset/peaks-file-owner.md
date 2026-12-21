---
'@dawcore/components': patch
---

`<daw-editor>` keeps what it knows about its clips' peaks files in one internal owner. With it, a clip removed while the arrangement no longer held it (a `<daw-track>` removed from the page after `removeTrack` on the editor's arrangement, or a `<daw-clip>` removed after `removeClip`) no longer leaves its loading preview behind. Before, a clip of the same id that came back was drawn from that stale preview (cut at the old zoom, with one row) until its peaks file arrived again, and when that fetch was cut off by a disconnect, a reconnect did not ask for the file again.

A page removal of a `<daw-track>` while an arrangement of the app is set that holds a track of that id (one built from the editor's own) leaves that track its clips. They were taken out of the app's arrangement, with no undo step, and the editor dropped what it held for them (a loaded clip's audio, a loading clip's `.dat` preview). A `<daw-clip>` the page removes after the editor's own arrangement let go of its clip, while the app's holds a clip of that id, leaves that clip its preview and the editor's record of it; they were dropped.
