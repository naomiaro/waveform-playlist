---
'@waveform-playlist/engine': patch
---

`removeClip()` removes a clip from a track whose other clips overlap, as one undo step (#1343). A tempo change can bring clips to overlap without an edit, and the removal goes through `updateTrack()`, which refuses any list with an overlap in it; a list that only takes clips away now passes, since every clip it keeps is one the track already holds.
