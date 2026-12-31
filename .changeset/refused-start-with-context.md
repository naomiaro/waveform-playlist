---
'@waveform-playlist/media-element-playout': patch
---

A play the browser refuses is reported with an `audioContext` too. Without a user gesture the browser leaves the context's `resume()` pending, so `isPlaying` stayed `true` with nothing heard, `playrejected` (`onPlayRefused` of `MediaElementProvider`) was not sent, and the first press of a play button only paused. A start that has to resume the context now asks the browser first (core's `askToPlay`) and ends at once when it is refused, also for an element that is muted or at volume 0. `on('play')` and `on('pause')` do not send the events of the question. Listeners on an `HTMLAudioElement` of your own get them: a `play` and a `pause` before the real `play`, and two `volumechange` events when its sound was off. Not detected in WebKit: an element a click has played before, in a new player with a new `AudioContext`.
