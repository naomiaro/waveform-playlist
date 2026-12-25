---
'@waveform-playlist/engine': patch
---

`announceArrangement()`: a file that could not be loaded while its track was undone is announced when an undo or a redo brings the track back. It was never announced (#1019). The same for a new track that names a file which failed while no track held it.
