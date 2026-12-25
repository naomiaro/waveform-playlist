---
'@waveform-playlist/media-element-playout': patch
'@waveform-playlist/browser': patch
'@dawcore/components': patch
---

`MediaElementProvider` follows a pause and a play made on the audio element itself, by a media key or by the page, as `<daw-player>` does: `isPlaying`, the buttons, the cursor and the screen reader messages. Before, after such a pause the Play/Pause button went on saying "Pause".

`MediaElementPlayout`: `isPlaying` follows such a pause and play too, and is settled when `play` and `pause` listeners run. A play from outside has the track's fades. `stop()` and the end of the audio forget the end of a bounded play, which would have ended a later play from outside; one that was paused and is played on from outside still ends where it was to.
