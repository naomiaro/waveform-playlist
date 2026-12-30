---
'@dawcore/components': patch
---

`<daw-editor>`: a `daw-timeupdate` listener that starts playback again (a seek while playing) no longer leaves a second frame loop beside the first, which sent `daw-timeupdate` twice per frame.
