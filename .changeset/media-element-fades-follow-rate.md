---
'@waveform-playlist/media-element-playout': patch
---

Fades follow the playback rate (#1060). A fade's `duration` is seconds of the media, so at any `playbackRate` a fade covers the part of the media that `<WaveformFades />` draws: at a rate of 2 a 2 s fade-out is heard for 1 s and ends with the media, where before it was scheduled in listening seconds and was not heard at all (and at 0.5 the media fell silent half-way through). A rate changed during playback schedules the fades again from the media's position, and at a rate of 0 the gain holds the envelope's value where the media stands.
