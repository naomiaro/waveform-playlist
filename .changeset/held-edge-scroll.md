---
'@waveform-playlist/browser': patch
---

Automatic scroll waits while the pointer holds a clip's trim handle or an annotation's edge, and follows playback again after the release. The timeline scrolled on under a pointer held still, and took the edge away from it. A drag setup of your own gets this with `useDragSensors()`.
