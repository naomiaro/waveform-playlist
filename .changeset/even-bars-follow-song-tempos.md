---
'@dawcore/components': patch
---

`<daw-editor scale-mode="beats">` uses every tempo of the song. It placed clips, notes, annotations, the playhead and the snaps by the first tempo alone, so after a tempo change they were away from their beats, and a dragged audio clip jumped when it was dropped.
