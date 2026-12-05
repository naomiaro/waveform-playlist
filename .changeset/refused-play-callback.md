---
'@waveform-playlist/browser': minor
---

New prop `onPlayRefused` on `WebAudioProvider` and `MediaElementProvider`: called with the refusal when a play cannot start. `onError` is not called for a refused play.

- `WebAudioProvider`: the engine refused to start a play (`init()` throws because the audio context cannot start, or the adapter's `play()`, or its `stop()` or `seek()` before a restart, throws), for a `play()` or a click on an annotation; the restart of a seek or a `setSelection` during playback; continuous play switched on during playback; or a play resumed on a rebuilt engine. Gets the engine's error. A play a newer request replaced is not reported.
- `MediaElementProvider`: the browser refused to start a play (most often no user gesture). Gets the browser's error. A refusal while nothing plays is not reported.
- The provider has already ended the play in its own state when it calls `onPlayRefused`, so a `play()` from the callback starts a new play; the `isPlaying` components read turns false with the next render. A throw from `onPlayRefused` is written to the console and goes no further. The prop is read when it is called: a new function identity rebuilds nothing.
- `WebAudioProvider`: a restart whose adapter `seek()` throws now ends as a refused play, as one whose `stop()` throws did; before, `play()` rejected (`setSelection` threw) and the provider kept saying it was playing.
