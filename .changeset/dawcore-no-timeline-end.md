---
'@dawcore/components': patch
---

**`<daw-editor>`'s timeline has no end (#851).** Playback no longer stops at the end of the audio; it rolls on until `stop()` or `pause()`. The `indefinite-playback` and `fill-viewport` attributes (and the `indefinitePlayback` and `fillViewport` properties) are removed: the editor always fills its area, and draws the ruler, the controls column and the playhead with no tracks too. The timeline is drawn one to two visible widths past the further of the visible right edge and the playhead, in steps of one visible width, as in the React editor. Annotation boundary edits (drag, `moveStartBoundary`, `moveEndBoundary`) have no end.
