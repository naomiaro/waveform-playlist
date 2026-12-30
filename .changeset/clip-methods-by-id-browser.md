---
'@waveform-playlist/browser': major
---

`useClipSplitting().splitClipAt(clipId, splitTime)` takes no track id: the clip id finds the clip on whichever track holds it (#1233). It returns `false` and changes nothing for a clip id no track holds, or a clip still loading, as before. The clip drags and the split call the engine's new clip methods, which find a clip by its id.
