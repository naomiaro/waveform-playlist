---
'@dawcore/components': patch
---

`<daw-editor scale-mode="beats">` uses every tempo of the song. Without `secondsToTicks` and `ticksToSeconds` it placed clips, notes, annotations, the playhead and the snaps by the first tempo alone, so after a tempo change they were away from their beats, and a dragged audio clip jumped when it was dropped. The two callbacks still count when the page sets them.
