---
'@dawcore/components': patch
---

**`<daw-editor>`'s timeline has no end (#851).** Playback no longer stops at the end of the audio; it rolls on until `stop()` or `pause()`, also when the last track is removed during playback (before, that stopped playback, fired `daw-stop` and rewound to 0; removing the last track while stopped or paused still rewinds to 0). The `indefinite-playback` and `fill-viewport` attributes (and the `indefinitePlayback` and `fillViewport` properties) are removed: the editor always fills its area, and draws the ruler, the controls column and the playhead with no tracks too. The timeline is drawn one to two visible widths past the further of the visible right edge and the playhead, in steps of one visible width, as in the React editor. Annotation boundary edits (drag, `moveStartBoundary`, `moveEndBoundary`) have no end.
