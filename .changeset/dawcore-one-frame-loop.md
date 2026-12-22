---
'@dawcore/components': patch
---

`<daw-editor>` and `<daw-player>`: a `daw-timeupdate` listener that starts playback again (a seek while playing) no longer leaves a second frame loop beside the first, which sent `daw-timeupdate` twice per frame.
