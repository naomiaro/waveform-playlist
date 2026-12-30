---
'@waveform-playlist/core': minor
'@waveform-playlist/media-element-playout': patch
'@waveform-playlist/playout': patch
'@waveform-playlist/browser': patch
'@dawcore/components': patch
---

`MediaElementProvider` follows a pause and a play made on the audio element itself, by a media key or by the page, as `<daw-player>` does: `isPlaying`, the buttons, the cursor and the screen reader messages. Before, after such a pause the Play/Pause button went on saying "Pause". A play made this way inside the selection stops at the selection's end, as with the Play button: core's `enginePlayed` play event takes an optional `end`.

`MediaElementPlayout`: `isPlaying` follows such a pause and play too, and is settled when `play` and `pause` listeners run. A play from outside has the track's fades. `stop()` and the end of the audio forget the end of a bounded play, which would have ended a later play from outside; one that was paused and is played on from outside still ends where it was to. A play from outside while the track's `AudioContext` is suspended waits until it has been resumed, and is refused (`playrejected`) when that is; before, the element ran on unheard. `getCurrentTime()` gives the time the audio was asked to rest or start at, not what the element rounds it to, and in a `play` listener where that play started. `setSource()` with a URL, a refused play and another `src` set by the page forget the end of a bounded play, and `seekTo()` before the length is known is kept. A `seekTo()` or a `play()` with a time below 0 is at 0. `seekTo()` during a play schedules the fades of the new place, and `MediaElementProvider` moves a play with it instead of starting the element again: after a `load()` of the page in the same task it does not play on. A `seekTo()` during a play also resumes an `AudioContext` that was suspended meanwhile, and one that is refused ends the play (`playrejected`). A seek made in a listener as the audio reaches its end is an end, not a pause.

A `load()` or a new `src` the page gives the audio element itself ends what played or was paused, in `MediaElementProvider` and `<daw-player>` as a new source of their own does: stopped, at 0, with `daw-stop` and no `daw-pause`, and a screen reader is not told. A time the page sets on the silent element moves the cursor in both, and the speed shown is the one the element plays at.

What else `MediaElementPlayout` now follows on the element: such a load ends the play (`isPlaying`; no `pause` event comes, as in the browser) and forgets the end of a bounded one, and an element that plays when it is given to `addTrack()` counts as playing. A bounded play whose audio loads late or waits for data stops at its end, no longer after the seconds have passed. While a play waits for the `AudioContext` the element stands where it will start, and a `seekTo()` meanwhile moves that place.

In Firefox a Pause or a Stop during a fade threw `Can't add events during a curve event` and the audio played on (`MediaElementPlayout`), or the next plays threw until the time of the fade was over (the Tone.js playout). Both now take a fade off with a new gain node.
