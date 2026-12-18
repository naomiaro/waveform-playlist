---
'@waveform-playlist/browser': patch
---

`WebAudioProvider`: a new selection while the first play waits for the audio context is what that play then plays (#1270). Before, the cursor and the highlight moved to the selection, and the audio played from the old position.

`setSelection` ignores a start that is not a finite number, as it ignores a `NaN`. Before, `WebAudioProvider` stored `Infinity` as the cursor. `MediaElementProvider` still holds it at the end of the audio.
