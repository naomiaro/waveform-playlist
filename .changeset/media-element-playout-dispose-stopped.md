---
'@waveform-playlist/media-element-playout': patch
---

A disposed `MediaElementPlayout` reports `isPlaying` `false`. Before, `dispose()` released the track and kept the `isPlaying` it had, so a playout disposed during playback still read as playing. `<daw-player>`, which disposes its playout when it is removed or moved, read as playing inside its `daw-stop` and until a reconnect (#726).
