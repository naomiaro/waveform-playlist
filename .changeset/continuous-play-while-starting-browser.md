---
'@waveform-playlist/browser': patch
---

`WebAudioProvider`: continuous play switched on while a play of an annotation is still starting (the first play waits for the audio context, or a play is queued behind an engine being built) drops the annotation's end, as it does during the play (#1271). Before, that play still stopped at the annotation's end. A `play(start, duration)` keeps its end.
