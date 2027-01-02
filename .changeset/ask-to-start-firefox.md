---
'@waveform-playlist/core': patch
---

`askToStart(audioContext)` asks Firefox also about a context that has run before. Firefox does not start one again that ran while the page had the microphone open, once that is closed and there was no click in the page: nothing was thrown there, and the play or the take waited with nothing said. It is refused now, with a `NotAllowedError`. It also takes Tone.js's `rawContext` (`Tone.getContext().rawContext`), which is a wrapper by default, and asks about the browser's context inside: Firefox answers for no wrapper. `Tone.getContext()` itself is not unwrapped.
