---
'@waveform-playlist/core': minor
'@waveform-playlist/media-element-playout': patch
'@waveform-playlist/playout': patch
'@waveform-playlist/browser': patch
'@dawcore/components': patch
---

`MediaElementProvider` follows a pause and a play made on the audio element itself, by a media key or by the page, as `<daw-player>` does: `isPlaying`, the buttons, the cursor and the screen reader messages. Before, after such a pause the Play/Pause button went on saying "Pause". A play made this way inside the selection stops at the selection's end, as with the Play button: core's `enginePlayed` play event takes an optional `end`.

`MediaElementPlayout`: `isPlaying` follows such a pause and play too, and is settled when `play` and `pause` listeners run. A play from outside has the track's fades. `stop()` and the end of the audio forget the end of a bounded play, which would have ended a later play from outside; one that was paused and is played on from outside still ends where it was to. A play from outside while the track's `AudioContext` is suspended waits until it has been resumed, and is refused (`playrejected`) when that is; before, the element ran on unheard. `getCurrentTime()` gives the time the audio was asked to rest or start at, not what the element rounds it to, and in a `play` listener where that play started. `setSource()` with a URL, a refused play and another `src` set by the page forget the end of a bounded play, and `seekTo()` before the length is known is kept.

What else `MediaElementPlayout` now follows on the element: a `load()` or a new `src` of the page during playback ends the play (`isPlaying`, and a `pause` event, which the browser does not send), and an element that plays when it is given to `addTrack()` counts as playing. A bounded play whose audio loads late or waits for data stops at its end, no longer after the seconds have passed. While a play waits for the `AudioContext` the element stands where it will start, and a `seekTo()` meanwhile moves that place.

In Firefox a Pause or a Stop during a fade threw `Can't add events during a curve event` and the audio played on (`MediaElementPlayout`), or the next plays threw until the time of the fade was over (the Tone.js playout). Both now take a fade off with a new gain node.
