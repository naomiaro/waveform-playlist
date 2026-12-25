---
'@waveform-playlist/core': minor
'@waveform-playlist/media-element-playout': patch
'@waveform-playlist/browser': patch
'@dawcore/components': patch
---

`MediaElementProvider` follows a pause and a play made on the audio element itself, by a media key or by the page, as `<daw-player>` does: `isPlaying`, the buttons, the cursor and the screen reader messages. Before, after such a pause the Play/Pause button went on saying "Pause". A play made this way inside the selection stops at the selection's end, as with the Play button: core's `enginePlayed` play event takes an optional `end`.

`MediaElementPlayout`: `isPlaying` follows such a pause and play too, and is settled when `play` and `pause` listeners run. A play from outside has the track's fades. `stop()` and the end of the audio forget the end of a bounded play, which would have ended a later play from outside; one that was paused and is played on from outside still ends where it was to. A play from outside while the track's `AudioContext` is suspended waits until it has been resumed, and is refused (`playrejected`) when that is; before, the element ran on unheard.
