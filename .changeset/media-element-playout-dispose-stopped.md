---
'@waveform-playlist/media-element-playout': patch
---

A disposed `MediaElementPlayout` reports `isPlaying` `false`. Before, `dispose()` released the track and kept the `isPlaying` it had, so a playout disposed during playback still read as playing. `<daw-player>`, which disposes its playout when it is removed or moved, read as playing after that until a reconnect; it now reads stopped, also inside the `daw-stop` it sends then (#726). A play with a duration (`play(when, offset, duration)`) whose playout is disposed before its end no longer calls the callback set with `setOnPlaybackComplete` afterwards.
