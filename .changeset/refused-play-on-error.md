---
'@waveform-playlist/browser': minor
---

New prop `onPlayRefused` on `WebAudioProvider` and `MediaElementProvider`: called with the refusal after a play that could not start has ended.

- `WebAudioProvider`: the engine refused to start a play (its `init()` throws because the audio context cannot start, or the adapter's `play()` throws), for a `play()` or the restart of a seek, a `setSelection`, an annotation click or a play resumed on a rebuilt engine. Gets the engine's error; `isPlaying` is already false and the cursor where that play started. A play a newer request replaced is not reported. `play()` resolves (before, a refused `init()` rejected its promise).
- `MediaElementProvider`: the browser refused to start a play (most often no user gesture). Gets the browser's error. A refusal while nothing plays is not reported.
- `onError` is not called for a refused play. A throw from `onPlayRefused` is written to the console and goes no further. The prop is read when it is called, so a new function identity rebuilds nothing.
