---
'@waveform-playlist/media-element-playout': patch
---

A muted player with an `audioContext` is silent at once in WebKit too. WebKit goes on sending the sound of a muted element to the context for seconds, so a short mute did nothing. `setMuted()` and `MediaElementPlayout.setMute()` now also set the output gain (`outputNode`) to 0, and an element that the page mutes itself is followed. `volume` keeps its value, and one set while muted is heard after.
